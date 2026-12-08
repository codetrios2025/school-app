const fs = require("fs");
const path = require("path");
const SchoolSettings = require("../models/SchoolSettings");
const User = require("../models/User");
const Branch = require("../models/Branch");
const { sendEmail } = require("../utils/sendEmail");
const { resolveSchoolBranding } = require("../services/schoolBranding");
const {
  removeUploadedFile,
  uploadDirectory,
} = require("../middleware/schoolLogoUpload");
const { validateEmail, validateEntityName, validatePhone } = require("../utils/contactValidation");

const editableFields = [
  "schoolName",
  "email",
  "phone",
  "website",
  "address",
  "city",
  "state",
  "country",
  "postalCode",
  "mapUrl",
  "affiliationNumber",
  "principalName",
  "primaryColor",
  "accentColor",
];
const normalizeWeeklyOffs = (value) => {
  let weeklyOffs = value;
  if (typeof weeklyOffs === "string") {
    try {
      weeklyOffs = JSON.parse(weeklyOffs);
    } catch {
      return null;
    }
  }
  if (!weeklyOffs || !Array.isArray(weeklyOffs.weekdays) || !Array.isArray(weeklyOffs.nthWeekdays)) {
    return null;
  }
  const weekdays = [...new Set(weeklyOffs.weekdays.map(Number))];
  if (weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return null;
  const nthWeekdays = weeklyOffs.nthWeekdays.map((item) => ({
    weekday: Number(item.weekday),
    occurrence: Number(item.occurrence),
  }));
  if (nthWeekdays.some((item) =>
    !Number.isInteger(item.weekday) || item.weekday < 0 || item.weekday > 6 ||
    !Number.isInteger(item.occurrence) || item.occurrence < 1 || item.occurrence > 5)) return null;
  return {
    weekdays,
    nthWeekdays: [...new Map(nthWeekdays.map((item) => [
      `${item.weekday}:${item.occurrence}`,
      item,
    ])).values()],
  };
};

const removeStoredLogo = (filename) => {
  if (!filename || path.basename(filename) !== filename) return;
  fs.unlink(path.join(uploadDirectory, filename), (error) => {
    if (error && error.code !== "ENOENT") {
      console.error("Unable to remove replaced school logo:", error);
    }
  });
};

const serializeSettings = (settings) => {
  const data = settings?.toObject ? settings.toObject() : settings || {};
  if (data.logo?.filename) {
    data.logo = {
      originalName: data.logo.originalName,
      mimeType: data.logo.mimeType,
      size: data.logo.size,
    };
    data.logoUrl = "/school-settings/logo";
  } else {
    data.logo = null;
    data.logoUrl = null;
  }
  for (const asset of ["signature", "seal"]) {
    if (data[asset]?.filename) {
      data[`${asset}Url`] = `/school-settings/${asset}`;
      data[asset] = {
        originalName: data[asset].originalName,
        mimeType: data[asset].mimeType,
        size: data[asset].size,
      };
    } else {
      data[asset] = null;
      data[`${asset}Url`] = null;
    }
  }
  data.whatsappConfigured = Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_WHATSAPP_NUMBER,
  );
  return data;
};

exports.getSchoolSettings = async (req, res) => {
  try {
    const branding = await resolveSchoolBranding(req.user);
    return res.json({
      success: true,
      data: {
        ...serializeSettings(branding.settings),
        schoolName: branding.settings?.schoolName || "",
        identityName: branding.schoolName,
        branchName: branding.branchName,
        branchCount: branding.branchCount,
        logoUrl: branding.logoUrl,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getSchoolBranding = async (req, res) => {
  try {
    const branding = await resolveSchoolBranding(req.user);
    return res.json({
      success: true,
      data: {
        schoolName: branding.schoolName,
        identityName: branding.schoolName,
        branchName: branding.branchName,
        branchCount: branding.branchCount,
        logoUrl: branding.logoUrl ? "/school-settings/branding/logo" : null,
        whatsappNotificationsEnabled: Boolean(
          branding.settings?.whatsappNotificationsEnabled,
        ),
        whatsappConfigured: Boolean(
          process.env.TWILIO_ACCOUNT_SID &&
          process.env.TWILIO_AUTH_TOKEN &&
          process.env.TWILIO_WHATSAPP_NUMBER,
        ),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getSchoolSettingsImage = async (req, res) => {
  const asset = req.params.asset;
  if (!["signature", "seal"].includes(asset)) {
    return res.status(404).json({ success: false, message: "School image not found" });
  }
  try {
    const settings = await SchoolSettings.findOne({ key: "school" })
      .select(`${asset}.filename ${asset}.mimeType`)
      .lean();
    const file = settings?.[asset];
    if (!file?.filename || path.basename(file.filename) !== file.filename) {
      return res.status(404).json({ success: false, message: "School image has not been configured" });
    }
    return res.sendFile(path.join(uploadDirectory, file.filename), {
      headers: {
        "Content-Type": file.mimeType || "application/octet-stream",
        "Cache-Control": "private, no-store",
      },
    }, (error) => {
      if (error && !res.headersSent) {
        return res.status(error.code === "ENOENT" ? 404 : 500).json({
          success: false,
          message: error.code === "ENOENT" ? "School image file is unavailable" : "Unable to load school image",
        });
      }
      return undefined;
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateSchoolSettings = async (req, res) => {
  let filesSaved = false;
  const uploadedFiles = {
    logo: req.files?.logo?.[0],
    signature: req.files?.signature?.[0],
    seal: req.files?.seal?.[0],
  };
  const cleanupUploads = () => Object.values(uploadedFiles).forEach(removeUploadedFile);
  try {
    const schoolName = String(req.body.schoolName || "").trim();
    if (!schoolName || schoolName.length > 100) {
      cleanupUploads();
      return res.status(400).json({
        success: false,
        message: "School name is required and must be 100 characters or fewer",
      });
    }
    const schoolNameError = validateEntityName(schoolName, "School name");
    if (schoolNameError) {
      cleanupUploads();
      return res.status(400).json({ success: false, message: schoolNameError });
    }

    const updates = { schoolName };
    for (const field of editableFields.filter((name) => name !== "schoolName")) {
      if (req.body[field] !== undefined) {
        updates[field] = String(req.body[field]).trim();
      }
    }
    const fieldError = [
      validateEmail(updates.email || "", "School email", true),
      validatePhone(updates.phone || "", "School phone", true),
    ].find(Boolean);
    if (fieldError) {
      cleanupUploads();
      return res.status(400).json({
        success: false,
        message: fieldError,
      });
    }
    for (const [field, label] of [
      ["mapUrl", "map"],
      ["website", "website"],
    ]) {
      if (!updates[field]) continue;
      try {
        const url = new URL(updates[field]);
        if (!["http:", "https:"].includes(url.protocol)) {
          throw new Error("Invalid URL protocol");
        }
      } catch {
        cleanupUploads();
        return res.status(400).json({
          success: false,
          message: `Enter a valid HTTP or HTTPS ${label} URL`,
        });
      }
    }
    for (const field of ["primaryColor", "accentColor"]) {
      if (updates[field] && !/^#[0-9A-Fa-f]{6}$/.test(updates[field])) {
        cleanupUploads();
        return res.status(400).json({ success: false, message: `Enter a valid ${field === "primaryColor" ? "primary" : "accent"} color in hex format.` });
      }
    }
    if (req.body.whatsappNotificationsEnabled !== undefined) {
      if (!["true", "false"].includes(req.body.whatsappNotificationsEnabled)) {
        cleanupUploads();
        return res.status(400).json({
          success: false,
          message: "WhatsApp setting must be true or false",
        });
      }
      updates.whatsappNotificationsEnabled =
        req.body.whatsappNotificationsEnabled === "true";
      if (
        updates.whatsappNotificationsEnabled &&
        !(
          process.env.TWILIO_ACCOUNT_SID &&
          process.env.TWILIO_AUTH_TOKEN &&
          process.env.TWILIO_WHATSAPP_NUMBER
        )
      ) {
        cleanupUploads();
        return res.status(400).json({
          success: false,
          message: "Configure Twilio credentials before enabling WhatsApp notifications",
        });
      }
    }
    if (req.body.weeklyOffs !== undefined) {
      const weeklyOffs = normalizeWeeklyOffs(req.body.weeklyOffs);
      if (!weeklyOffs) {
        cleanupUploads();
        return res.status(400).json({
          success: false,
          message: "Weekly off settings contain an invalid weekday or occurrence",
        });
      }
      updates.weeklyOffs = weeklyOffs;
    }

    const current = await SchoolSettings.findOne({ key: "school" });
    const previousFiles = {};
    for (const asset of ["logo", "signature", "seal"]) {
      const file = uploadedFiles[asset];
      previousFiles[asset] = current?.[asset]?.filename;
      if (file) {
        updates[asset] = {
          originalName: path.basename(file.originalname.replace(/\\/g, "/")).slice(0, 255),
          filename: file.filename,
          mimeType: file.mimetype,
          size: file.size,
        };
      }
    }
    const settings = await SchoolSettings.findOneAndUpdate(
      { key: "school" },
      { $set: updates },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    filesSaved = true;
    for (const asset of ["logo", "signature", "seal"]) {
      const file = uploadedFiles[asset];
      if (file && previousFiles[asset] !== file.filename) {
        removeStoredLogo(previousFiles[asset]);
      }
    }
    const branding = await resolveSchoolBranding(req.user);
    return res.json({
      success: true,
      data: {
        ...serializeSettings(settings),
        identityName: branding.schoolName,
        branchName: branding.branchName,
        branchCount: branding.branchCount,
      },
    });
  } catch (error) {
    if (!filesSaved) cleanupUploads();
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.sendTestEmail = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("name email").lean();
    if (!user?.email) {
      return res.status(400).json({
        success: false,
        message: "Your account does not have a recipient email address",
      });
    }

    await sendEmail({
      to: user.email,
      subject: "School App SMTP test",
      html: `<p>Hello ${String(user.name || "Administrator").replace(/[&<>"']/g, "")},</p><p>This test confirms that the school app can send email through the configured SMTP server.</p>`,
    });
    return res.json({
      success: true,
      message: `Test email sent to ${user.email}`,
    });
  } catch (error) {
    console.error("SMTP test email failed:", {
      code: error.code,
      command: error.command,
      responseCode: error.responseCode,
      message: error.message,
    });
    const message = String(error.message || "").startsWith("SMTP configuration is incomplete")
      ? error.message
      : error.code === "EAUTH"
        ? "SMTP authentication failed. Check the SMTP username and password; Gmail requires an App Password."
        : error.code === "EENVELOPE"
          ? "The SMTP server rejected the test recipient address."
          : "The SMTP test email could not be sent. Check the server logs and SMTP settings.";
    return res.status(502).json({ success: false, message });
  }
};

exports.getSchoolLogo = async (req, res) => {
  try {
    const settings = await SchoolSettings.findOne({ key: "school" })
      .select("logo.filename logo.mimeType")
      .lean();
    const branch = settings?.logo?.filename
      ? null
      : await Branch.findOne({
        _id: req.user.branchId,
        organizationId: req.user.organizationId,
      }).select("logo.filename logo.mimeType").lean();
    const logo = settings?.logo?.filename ? settings.logo : branch?.logo;
    const filename = logo?.filename;
    if (!filename || path.basename(filename) !== filename) {
      return res.status(404).json({
        success: false,
        message: "School logo has not been configured",
      });
    }
    return res.sendFile(
      path.join(uploadDirectory, filename),
      {
        headers: {
          "Content-Type": logo.mimeType,
          "Cache-Control": "private, no-store",
        },
      },
      (error) => {
        if (error && !res.headersSent) {
          res.status(error.code === "ENOENT" ? 404 : 500).json({
            success: false,
            message:
              error.code === "ENOENT"
                ? "School logo file is unavailable"
                : "Unable to load school logo",
          });
        }
      },
    );
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
