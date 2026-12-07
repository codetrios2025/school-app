const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const Announcement = require("../models/Announcement");
const Class = require("../models/Class");
const CommunicationAlertSetting = require("../models/CommunicationAlertSetting");
const CommunicationProviderSettings = require("../models/CommunicationProviderSettings");
const CommunicationSettings = require("../models/CommunicationSettings");
const CommunicationTemplate = require("../models/CommunicationTemplate");
const DeliveryLog = require("../models/DeliveryLog");
const ParentPreference = require("../models/ParentPreference");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const { encryptSecret } = require("../utils/communicationEncryption");
const { sendWithProvider } = require("../services/communicationProviders");
const {
  CHANNELS,
  ensureCommunicationDefaults,
  getCommunicationSettings,
  getQuotaSnapshot,
  processDeliveryQueue,
  queueAnnouncement,
  resolveAudience,
} = require("../services/communication");
const { getTeacherScope } = require("../services/teacherScope");
const { withTenantContext } = require("../plugins/tenantScope");

const uploadDirectory = path.join(__dirname, "..", "uploads", "communication");
fs.mkdirSync(uploadDirectory, { recursive: true });

const tenantFilter = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || null,
});
const sendError = (res, error, fallbackMessage = "Communication request failed") => {
  const status = error.status || (error.name === "ValidationError" ? 400 : 500);
  return res.status(status).json({
    success: false,
    message: status >= 500 ? fallbackMessage : error.message,
    ...(error.code && { code: error.code }),
  });
};
const validateObjectId = (value) => mongoose.Types.ObjectId.isValid(value);
const assertCommunicationAdmin = (req) => {
  if (!["Org Admin", "Branch Admin"].includes(req.user.roleName)) {
    throw Object.assign(new Error("Provider settings are available to organization and branch administrators only."), { status: 403 });
  }
};
exports.listAnnouncements = async (req, res) => {
  try {
    const filter = tenantFilter(req);
    if (req.user.role === "teacher") filter.createdBy = req.user.id;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const [data, total] = await Promise.all([
      Announcement.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Announcement.countDocuments(filter),
    ]);
    return res.json({ success: true, data, pagination: { page, limit, total } });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.createAnnouncement = async (req, res) => {
  try {
    const title = String(req.body.title || "").trim();
    const body = String(req.body.body || "").trim();
    if (!title || !body || title.length > 160 || body.length > 10000) {
      return res.status(400).json({ success: false, message: "Enter a title and message within the allowed length." });
    }
    let input;
    try {
      input = {
        ...req.body,
        channels: typeof req.body.channels === "string" ? JSON.parse(req.body.channels) : req.body.channels,
        audience: typeof req.body.audience === "string" ? JSON.parse(req.body.audience) : req.body.audience,
        title,
        body,
      };
    } catch {
      return res.status(400).json({ success: false, message: "Audience or channel data is invalid." });
    }
    const result = await queueAnnouncement({
      user: req.user,
      academicYearId: req.academicYear?._id,
      input,
      attachment: req.file,
      io: req.app.get("io"),
    });
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    if (req.file?.path) fs.promises.unlink(req.file.path).catch((unlinkError) => {
      console.error("Communication attachment cleanup failed:", unlinkError.message);
    });
    return sendError(res, error);
  }
};

exports.getClasses = async (req, res) => {
  try {
    const filter = {};
    if (req.user.role === "teacher") {
      const scope = await getTeacherScope(req.user, req.academicYear?._id);
      filter._id = [...new Set([
        ...scope.classTeacherOf.map((item) => String(item._id)),
        ...scope.teachingMap.map((item) => String(item.classId?._id || item.classId)),
      ])];
    }
    const classes = await Class.find(filter).select("_id className section").sort({ className: 1, section: 1 }).lean();
    const enrollmentCounts = classes.length
      ? await StudentEnrollment.aggregate([
        {
          $match: {
            ...tenantFilter(req),
            academicYearId: req.academicYear?._id,
            classId: { $in: classes.map((schoolClass) => schoolClass._id) },
            status: { $in: ["enrolled", "repeated", "promoted"] },
          },
        },
        { $group: { _id: "$classId", studentCount: { $sum: 1 } } },
      ])
      : [];
    const countsByClass = new Map(enrollmentCounts.map((item) => [String(item._id), item.studentCount]));
    const counts = classes.map((schoolClass) => ({
      ...schoolClass,
      studentCount: countsByClass.get(String(schoolClass._id)) || 0,
    }));
    return res.json({ success: true, data: counts });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.searchStudents = async (req, res) => {
  try {
    const query = String(req.query.q || "").trim();
    if (query.length < 2 || query.length > 100) {
      return res.json({ success: true, data: [] });
    }
    const data = await resolveAudience({
      user: req.user,
      academicYearId: req.academicYear?._id,
      search: query,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.previewAudience = async (req, res) => {
  try {
    const recipients = await resolveAudience({
      user: req.user,
      audience: req.body.audience,
      academicYearId: req.academicYear?._id,
    });
    const channels = [...new Set(["inApp", ...(req.body.channels || [])])];
    const counts = Object.fromEntries(CHANNELS.map((channel) => [channel, 0]));
    for (const recipient of recipients) {
      for (const channel of channels) {
        if (channel === "inApp" && recipient.userId) counts[channel] += 1;
        if (channel === "email" && recipient.email) counts[channel] += 1;
        if (["sms", "whatsapp"].includes(channel) && recipient.phone) counts[channel] += 1;
      }
    }
    return res.json({ success: true, data: { recipientCount: recipients.length, channelCounts: counts } });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.listTemplates = async (req, res) => {
  const identity = tenantFilter(req);
  try {
    await ensureCommunicationDefaults(identity.organizationId, identity.branchId);
  } catch (error) {
    console.error("[communication] Initializing message templates failed:", error.stack || error);
    return res.json({
      success: true,
      data: [],
      warning: "Message templates could not be initialized. Retry to load them.",
    });
  }
  try {
    const data = await CommunicationTemplate.find(identity).sort({ channel: 1, name: 1 }).lean();
    return res.json({ success: true, data });
  } catch (error) {
    console.error("[communication] Loading templates failed:", error.stack || error);
    return sendError(res, error, "Unable to load message templates. Please retry.");
  }
};

exports.createTemplate = async (req, res) => {
  try {
    assertCommunicationAdmin(req);
    const { name, channel, body } = req.body;
    if (!String(name || "").trim() || !String(body || "").trim() || !CHANNELS.includes(channel) || channel === "inApp") {
      return res.status(400).json({ success: false, message: "Enter a template name, message, and supported external channel." });
    }
    const template = await CommunicationTemplate.create({
      ...tenantFilter(req),
      name: String(name).trim(),
      channel,
      subject: String(req.body.subject || "").trim(),
      body: String(body).trim(),
      createdBy: req.user.id,
    });
    return res.status(201).json({ success: true, data: template });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.updateTemplate = async (req, res) => {
  try {
    assertCommunicationAdmin(req);
    if (!validateObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid template." });
    const template = await CommunicationTemplate.findOneAndUpdate(
      { _id: req.params.id, ...tenantFilter(req) },
      { $set: { name: req.body.name, subject: req.body.subject || "", body: req.body.body } },
      { new: true, runValidators: true },
    );
    if (!template) return res.status(404).json({ success: false, message: "Template not found." });
    return res.json({ success: true, data: template });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.deleteTemplate = async (req, res) => {
  try {
    assertCommunicationAdmin(req);
    const template = await CommunicationTemplate.findOneAndDelete({
      _id: req.params.id,
      ...tenantFilter(req),
      isSystem: { $ne: true },
    });
    if (!template) return res.status(404).json({ success: false, message: "Template not found or is read-only." });
    return res.json({ success: true });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.listDeliveryLogs = async (req, res) => {
  try {
    const filter = tenantFilter(req);
    if (req.query.status && ["queued", "sent", "delivered", "failed"].includes(req.query.status)) filter.status = req.query.status;
    if (req.query.channel && CHANNELS.includes(req.query.channel)) filter.channel = req.query.channel;
    if (req.user.role === "teacher") {
      const ownAnnouncements = await Announcement.find({ ...tenantFilter(req), createdBy: req.user.id }).distinct("_id");
      filter.announcementId = { $in: ownAnnouncements };
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const [data, total] = await Promise.all([
      DeliveryLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      DeliveryLog.countDocuments(filter),
    ]);
    return res.json({ success: true, data, pagination: { page, limit, total } });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.retryDelivery = async (req, res) => {
  try {
    if (!validateObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid delivery log." });
    const filter = { _id: req.params.id, ...tenantFilter(req), status: "failed" };
    if (req.user.role === "teacher") {
      filter.announcementId = {
        $in: await Announcement.find({ ...tenantFilter(req), createdBy: req.user.id }).distinct("_id"),
      };
    }
    const delivery = await DeliveryLog.findOneAndUpdate(
      filter,
      { $set: { status: "queued", retryCount: 0, nextAttemptAt: new Date(), error: "", lockedAt: null } },
      { new: true },
    );
    if (!delivery) return res.status(404).json({ success: false, message: "Failed delivery not found." });
    await processDeliveryQueue({
      ...tenantFilter(req),
      io: req.app.get("io"),
      limit: 1,
    });
    return res.json({ success: true });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.getAlerts = async (req, res) => {
  try {
    return res.json({ success: true, data: await getCommunicationSettings(req.user.organizationId, req.user.branchId) });
  } catch (error) {
    console.error("[communication] Loading alert settings failed:", error.stack || error);
    return res.json({
      success: true,
      data: [],
      warning: "Alert settings could not be initialized. Retry to load them.",
    });
  }
};

exports.updateAlerts = async (req, res) => {
  try {
    assertCommunicationAdmin(req);
    const allowed = new Set((await getCommunicationSettings(req.user.organizationId, req.user.branchId)).map((item) => item.key));
    if (!Array.isArray(req.body.alerts)) return res.status(400).json({ success: false, message: "Alerts must be an array." });
    const alerts = req.body.alerts.map((alert) => {
      if (!allowed.has(alert.key) || !Array.isArray(alert.channels) ||
        alert.channels.some((channel) => !CHANNELS.includes(channel))) {
        throw Object.assign(new Error("An alert setting contains an invalid key or channel."), { status: 400 });
      }
      return {
        key: alert.key,
        enabled: Boolean(alert.enabled),
        channels: [...new Set(alert.channels)],
        body: String(alert.body || "").slice(0, 10000),
      };
    });
    const identity = tenantFilter(req);
    await withTenantContext(null, async () => {
      await Promise.all(alerts.map(async (alert) => {
        const filter = { ...identity, key: alert.key };
        const update = {
          $set: {
            enabled: alert.enabled,
            channels: alert.channels,
            body: alert.body,
          },
          $setOnInsert: { ...identity, key: alert.key },
        };
        try {
          await CommunicationAlertSetting.updateOne(filter, update, { upsert: true, runValidators: true });
        } catch (error) {
          if (error.code !== 11000) throw error;
          await CommunicationAlertSetting.updateOne(filter, update.$set, { runValidators: true });
        }
      }));
    });
    return res.json({ success: true, data: alerts });
  } catch (error) {
    console.error("[communication] Updating alert settings failed:", error.stack || error);
    return sendError(res, error);
  }
};

exports.getProviderSettings = async (req, res) => {
  try {
    assertCommunicationAdmin(req);
    const settings = await CommunicationProviderSettings.findOne(tenantFilter(req))
      .select("+smtpPasswordEncrypted +smsAccountSidEncrypted +smsAuthTokenEncrypted")
      .lean();
    const data = settings || {};
    return res.json({
      success: true,
      data: {
        emailFromName: data.emailFromName || "",
        emailFrom: data.emailFrom || "",
        smtpHost: data.smtpHost || "",
        smtpPort: data.smtpPort || "",
        smtpUsername: data.smtpUsername || "",
        smsSenderId: data.smsSenderId || "",
        dltEntityId: data.dltEntityId || "",
        smsTemplateId: data.smsTemplateId || "",
        whatsappFrom: data.whatsappFrom || "",
        whatsappTemplateId: data.whatsappTemplateId || "",
        hasSmtpPassword: Boolean(data.smtpPasswordEncrypted),
        hasSmsCredentials: Boolean(data.smsAccountSidEncrypted && data.smsAuthTokenEncrypted),
        providerMode: process.env.COMMUNICATION_PROVIDER_MODE || "mock",
      },
    });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.saveProviderSettings = async (req, res) => {
  try {
    assertCommunicationAdmin(req);
    const allowed = [
      "emailFromName", "emailFrom", "smtpHost", "smtpPort", "smtpUsername", "smsSenderId",
      "dltEntityId", "smsTemplateId", "whatsappFrom", "whatsappTemplateId",
    ];
    const set = Object.fromEntries(allowed.filter((key) => req.body[key] !== undefined).map((key) => [key, req.body[key]]));
    for (const [field, secretField] of [
      ["smtpPassword", "smtpPasswordEncrypted"],
      ["smsAccountSid", "smsAccountSidEncrypted"],
      ["smsAuthToken", "smsAuthTokenEncrypted"],
    ]) {
      if (req.body[field]) set[secretField] = encryptSecret(req.body[field]);
    }
    const identity = tenantFilter(req);
    let data;
    try {
      data = await withTenantContext(null, async () => await CommunicationProviderSettings.findOneAndUpdate(
        identity,
        { $set: set, $setOnInsert: identity },
        { returnDocument: "after", upsert: true, runValidators: true, select: "-smtpPasswordEncrypted -smsAccountSidEncrypted -smsAuthTokenEncrypted" },
      ).lean());
    } catch (error) {
      if (error.code !== 11000) throw error;
      data = await withTenantContext(null, async () => await CommunicationProviderSettings.findOneAndUpdate(
        identity,
        { $set: set },
        { returnDocument: "after", runValidators: true, select: "-smtpPasswordEncrypted -smsAccountSidEncrypted -smsAuthTokenEncrypted" },
      ).lean());
    }
    return res.json({ success: true, data: { emailFromName: data.emailFromName, emailFrom: data.emailFrom } });
  } catch (error) {
    console.error("[communication] Saving provider settings failed:", error.stack || error);
    return sendError(res, error);
  }
};

exports.sendTestMessage = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("email phone mobile").lean();
    const channel = req.body.channel;
    if (!user || !["email", "sms", "whatsapp"].includes(channel)) {
      return res.status(400).json({ success: false, message: "Choose an available test channel." });
    }
    const to = channel === "email" ? user.email : user.phone || user.mobile;
    if (!to) return res.status(400).json({ success: false, message: `Your account has no ${channel} address.` });
    const result = await sendWithProvider({
      channel,
      to,
      subject: "Communication test message",
      body: "This is a test message sent to your own account.",
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
    });
    return res.json({
      success: true,
      data: { provider: result.provider, unavailable: Boolean(result.unavailable), message: result.reason || "Test message sent to your own contact." },
    });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.getQuota = async (req, res) => {
  try {
    return res.json({ success: true, data: await getQuotaSnapshot(tenantFilter(req)) });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.getPreferences = async (req, res) => {
  try {
    const preferences = await ParentPreference.findOne({
      ...tenantFilter(req),
      userId: req.user.id,
    }).lean();
    return res.json({ success: true, data: preferences || { optedOutChannels: [] } });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.updatePreferences = async (req, res) => {
  try {
    const channels = [...new Set(req.body.optedOutChannels || [])];
    if (channels.some((channel) => !["email", "sms", "whatsapp"].includes(channel))) {
      return res.status(400).json({ success: false, message: "Choose valid preference channels." });
    }
    const identity = { ...tenantFilter(req), userId: req.user.id };
    let data;
    try {
      data = await withTenantContext(null, async () => await ParentPreference.findOneAndUpdate(
        identity,
        { $set: { optedOutChannels: channels }, $setOnInsert: identity },
        { returnDocument: "after", upsert: true, runValidators: true },
      ).lean());
    } catch (error) {
      if (error.code !== 11000) throw error;
      data = await withTenantContext(null, async () => await ParentPreference.findOneAndUpdate(
        identity,
        { $set: { optedOutChannels: channels } },
        { returnDocument: "after", runValidators: true },
      ).lean());
    }
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.downloadAttachment = async (req, res) => {
  try {
    const announcement = await Announcement.findOne({ _id: req.params.id, ...tenantFilter(req) }).lean();
    if (!announcement?.attachment?.filename) return res.status(404).json({ success: false, message: "Attachment not found." });
    const filename = path.basename(announcement.attachment.filename);
    const filePath = path.join(uploadDirectory, filename);
    if (!fs.existsSync(filePath)) return res.status(404).json({ success: false, message: "Attachment file is unavailable." });
    res.setHeader("Content-Type", announcement.attachment.mimetype || "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(announcement.attachment.originalName || "attachment")}"`);
    return res.sendFile(filePath);
  } catch (error) {
    return sendError(res, error);
  }
};

exports.removeAnnouncement = async (req, res) => {
  try {
    const announcement = await Announcement.findOneAndDelete({ _id: req.params.id, ...tenantFilter(req), createdBy: req.user.id });
    if (!announcement) return res.status(404).json({ success: false, message: "Announcement not found." });
    if (announcement.attachment?.filename) {
      await fs.promises.unlink(path.join(uploadDirectory, path.basename(announcement.attachment.filename))).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    await DeliveryLog.deleteMany({ announcementId: announcement._id, ...tenantFilter(req) });
    return res.json({ success: true });
  } catch (error) {
    return sendError(res, error);
  }
};

