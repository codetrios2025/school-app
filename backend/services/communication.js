const mongoose = require("mongoose");
const Announcement = require("../models/Announcement");
const AcademicYear = require("../models/AcademicYear");
const Class = require("../models/Class");
const CommunicationAlertSetting = require("../models/CommunicationAlertSetting");
const CommunicationSettings = require("../models/CommunicationSettings");
const CommunicationTemplate = require("../models/CommunicationTemplate");
const DeliveryLog = require("../models/DeliveryLog");
const Fee = require("../models/Fee");
const Organization = require("../models/Organization");
const ParentPreference = require("../models/ParentPreference");
const ParentStudentLink = require("../models/ParentStudentLink");
const PortalAssignment = require("../models/PortalAssignment");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const Subscription = require("../models/Subscription");
const User = require("../models/User");
const Branch = require("../models/Branch");
const { withTenantContext } = require("../plugins/tenantScope");
const { getTeacherScope } = require("./teacherScope");
const { createUserNotifications } = require("./userNotifications");
const { sendWithProvider } = require("./communicationProviders");

const EXTERNAL_CHANNELS = ["email", "sms", "whatsapp"];
const CHANNELS = ["inApp", ...EXTERNAL_CHANNELS];
const notificationCategoryForAlert = (key = "") => {
  if (key.startsWith("fee_")) return "fees";
  if (key.startsWith("certificate_")) return "certificates";
  if (key.startsWith("exam_") || key === "results_published") return "exam";
  if (key.startsWith("classwork_")) return "assignment";
  if (key === "student_absent") return "attendance";
  if (key.startsWith("payroll_")) return "payroll";
  if (key.startsWith("library_")) return "library";
  if (key.startsWith("transport_")) return "transport";
  if (key.startsWith("staff_attendance_")) return "staff_attendance";
  if (key.startsWith("leave_request_")) return "leave";
  return "announcement";
};
const ROLE_AUDIENCES = new Set(["parents", "students", "teachers", "staff"]);
const ALERT_DEFAULTS = {
  student_absent: { enabled: true, channels: ["inApp"], body: "{studentName} was marked absent on {date}." },
  leave_request_submitted: { enabled: true, channels: ["inApp"], body: "{employeeName} submitted a {leaveType} leave request." },
  leave_request_approved: { enabled: true, channels: ["inApp"], body: "Your {leaveType} leave request was approved." },
  leave_request_rejected: { enabled: true, channels: ["inApp"], body: "Your {leaveType} leave request was rejected. {remarks}" },
  fee_due_soon: { enabled: false, channels: ["inApp", "email"], body: "A fee payment of {amount} for {studentName} is due soon." },
  fee_overdue: { enabled: false, channels: ["inApp", "email"], body: "A fee payment of {amount} for {studentName} is overdue." },
  exam_schedule_created: { enabled: false, channels: ["inApp", "email"], body: "The exam schedule for {className} has been updated." },
  results_published: { enabled: false, channels: ["inApp", "email"], body: "Results for {className} are now available." },
  classwork_posted: { enabled: false, channels: ["inApp", "email"], body: "New classwork has been posted for {className}." },
  classwork_due_tomorrow: { enabled: false, channels: ["inApp", "email"], body: "Classwork for {className} is due tomorrow." },
  holiday_notice: { enabled: false, channels: ["inApp", "email"], body: "{schoolName} notice: {date}." },
  admission_enquiry_received_staff: { enabled: true, channels: ["inApp"], body: "A new admissions enquiry has been received." },
  payroll_payslip_ready: { enabled: true, channels: ["inApp"], body: "Your payslip for {month} is ready." },
  library_due_tomorrow: { enabled: true, channels: ["inApp"], body: "{bookTitle} is due tomorrow, {memberName}." },
  library_issued: { enabled: true, channels: ["inApp"], body: "{bookTitle} was issued and is due on {dueDate}." },
  library_overdue: { enabled: true, channels: ["inApp"], body: "{bookTitle} is overdue, {memberName}." },
  library_reservation_ready: { enabled: true, channels: ["inApp"], body: "{bookTitle} is ready to collect until {heldUntil}." },
  library_fine_added: { enabled: true, channels: ["inApp"], body: "A library fine of {amount} was added for {bookTitle}." },
  transport_document_expiry: { enabled: true, channels: ["inApp"], body: "{documentType} for vehicle {vehicleNumber} expires in {daysLeft} day(s)." },
  transport_bus_started: { enabled: false, channels: ["inApp", "email"], body: "The bus for {routeName} has started." },
  transport_bus_reached: { enabled: false, channels: ["inApp", "email"], body: "The bus for {routeName} has reached the stop area." },
  transport_route_changed: { enabled: true, channels: ["inApp"], body: "Transport route details for {routeName} have changed. {message}" },
  admission_enquiry_received: { enabled: false, channels: ["email"], body: "Hello, we received the enquiry for {studentName}. We will contact you soon." },
  admission_visit_scheduled: { enabled: false, channels: ["email"], body: "A visit has been scheduled for {studentName} at {schoolName}." },
  admission_documents_pending: { enabled: false, channels: ["email"], body: "Documents are pending for {studentName}'s application to {schoolName}." },
  admission_approved: { enabled: false, channels: ["email"], body: "The application for {studentName} has been approved by {schoolName}." },
  admission_waitlisted: { enabled: false, channels: ["email"], body: "The application for {studentName} has been waitlisted by {schoolName}." },
  admission_rejected: { enabled: false, channels: ["email"], body: "The application for {studentName} was not accepted by {schoolName}." },
  admission_admitted: { enabled: false, channels: ["email"], body: "{studentName} has been admitted to {schoolName}." },
  admission_followup_due: { enabled: true, channels: ["inApp"], body: "Follow-up is due for {studentName}." },
  certificate_request_received: { enabled: true, channels: ["inApp"], body: "We received your {certificateType} request." },
  certificate_ready: { enabled: true, channels: ["inApp"], body: "Your {certificateType} is ready to download." },
  certificate_request_rejected: { enabled: true, channels: ["inApp"], body: "Your {certificateType} request was not approved. {remarks}" },
};

const idOf = (value) => String(value?._id || value || "");
const todayDateKey = (date = new Date()) => date.toISOString().slice(0, 10);
const DEFAULT_TEMPLATES = [
  {
    name: "Email announcement",
    channel: "email",
    subject: "{schoolName} announcement",
    body: "Hello {studentName},\n\n{schoolName} has an update for {className}.\n{date}",
  },
  {
    name: "SMS announcement",
    channel: "sms",
    body: "{schoolName}: Update for {studentName} ({className}). {date}",
  },
  {
    name: "WhatsApp announcement",
    channel: "whatsapp",
    body: "Hello {studentName}, {schoolName} has an update for {className}. {date}",
  },
];
const tenantOf = (user) => ({
  organizationId: user.organizationId,
  branchId: user.branchId || null,
});
const activeUserQuery = {
  $or: [{ status: "active" }, { status: { $exists: false } }],
};

const renderTemplate = (body, variables = {}) =>
  String(body || "").replace(/\{(studentName|className|date|amount|schoolName|employeeName|leaveType|remarks|month|memberName|bookTitle|dueDate|heldUntil|message|documentType|vehicleNumber|daysLeft|routeName)\}/g, (_match, key) =>
    String(variables[key] ?? ""),
  );

const getDefaultAlerts = () => Object.entries(ALERT_DEFAULTS).map(([key, value]) => ({
  key,
  ...value,
}));

const ignoreDuplicateKey = async (operation) => {
  try {
    return await operation;
  } catch (error) {
    if (error.code !== 11000) throw error;
    return null;
  }
};

const normalizeAlert = (fallback, existing = {}) => ({
  ...fallback,
  key: fallback.key,
  enabled: typeof existing.enabled === "boolean" ? existing.enabled : fallback.enabled,
  channels: Array.isArray(existing.channels)
    ? existing.channels.filter((channel) => CHANNELS.includes(channel))
    : fallback.channels,
  body: typeof existing.body === "string" ? existing.body : fallback.body,
});

const ensureCommunicationDefaults = async (organizationId, branchId = null) => {
  if (!organizationId) throw new Error("An organization is required to initialize Communication defaults.");
  const identity = { organizationId, branchId: branchId || null };
  return withTenantContext(null, async () => {
    const templates = DEFAULT_TEMPLATES.map((template) => ({
      ...identity,
      ...template,
      isSystem: true,
    }));
    await Promise.all(templates.map((template) => ignoreDuplicateKey(CommunicationTemplate.updateOne(
      {
        ...identity,
        name: template.name,
        channel: template.channel,
      },
      { $setOnInsert: template },
      { upsert: true, setDefaultsOnInsert: true },
    ))));

    const defaultAlerts = getDefaultAlerts();
    const [existingAlertSettings, legacySettings] = await Promise.all([
      CommunicationAlertSetting.find(identity).lean(),
      CommunicationSettings.findOne(identity).lean(),
    ]);
    const currentAlerts = Array.isArray(legacySettings?.alerts) ? legacySettings.alerts : [];
    const legacyByKey = new Map(currentAlerts
      .filter((alert) => alert?.key)
      .map((alert) => [alert.key, alert]));
    const hasLegacyGeneratedDefaults = currentAlerts.length === defaultAlerts.length &&
      defaultAlerts.every((fallback) => {
        const current = legacyByKey.get(fallback.key);
        return current?.enabled === true &&
          JSON.stringify(current.channels) === JSON.stringify(fallback.channels) &&
          current.body === fallback.body;
      });
    if (hasLegacyGeneratedDefaults) legacyByKey.clear();
    const existingByKey = new Map(existingAlertSettings.map((alert) => [alert.key, alert]));

    await Promise.all(defaultAlerts.map((fallback) => {
      if (existingByKey.has(fallback.key)) return Promise.resolve();
      const alert = normalizeAlert(fallback, legacyByKey.get(fallback.key));
      const filter = { ...identity, key: alert.key };
      return ignoreDuplicateKey(CommunicationAlertSetting.updateOne(
        filter,
        { $setOnInsert: { ...identity, ...alert } },
        { upsert: true, setDefaultsOnInsert: true },
      ));
    }));

    const storedAlerts = await CommunicationAlertSetting.find(identity).lean();
    const storedByKey = new Map(storedAlerts.map((alert) => [alert.key, alert]));
    const alerts = defaultAlerts.map((fallback) =>
      normalizeAlert(fallback, storedByKey.get(fallback.key)));
    if (legacySettings && defaultAlerts.every((alert) => storedByKey.has(alert.key))) {
      await CommunicationSettings.deleteOne(identity);
    }
    return { templates, alerts };
  });
};

const ensureCommunicationDefaultsForOrganization = async (organizationId) => {
  const branches = await withTenantContext(null, async () =>
    await Branch.find({ organizationId }).select("_id").lean());
  if (!branches.length) return [await ensureCommunicationDefaults(organizationId)];
  const results = [];
  for (const branch of branches) {
    results.push(await ensureCommunicationDefaults(organizationId, branch._id));
  }
  return results;
};

const getCommunicationSettings = async (organizationId, branchId) => {
  const defaults = await ensureCommunicationDefaults(organizationId, branchId);
  return defaults.alerts;
};

const getStudentRecipients = async (students, branchId) => {
  if (!students?.length) return [];
  const recipientMap = new Map();
  const studentIds = students.map((student) => idOf(student._id));
  const userIds = students.map((student) => idOf(student.userId)).filter(Boolean);
  const parentLinks = studentIds.length
    ? await ParentStudentLink.find({ studentId: { $in: studentIds } })
      .select("studentId parentUserId")
      .lean()
    : [];
  const parentUserIds = parentLinks.map((link) => idOf(link.parentUserId));
  const allUsers = await User.find({
    _id: { $in: [...new Set([...userIds, ...parentUserIds])] },
    ...activeUserQuery,
  }).select("name email phone mobile role").lean();
  const usersById = new Map(allUsers.map((user) => [idOf(user._id), user]));
  const addUser = (user, student = null) => {
    if (!user?._id) return;
    recipientMap.set(`user:${idOf(user._id)}`, {
      userId: user._id,
      recipientKey: `user:${idOf(user._id)}`,
      name: user.name || student?.name || "School community member",
      studentName: student?.name || student?.userId?.name || "",
      email: user.email || "",
      phone: student?.guardianContactNumber || student?.fatherContactNumber ||
        student?.motherContactNumber || student?.contactNumber || user.phone || user.mobile || "",
      studentId: student?._id || null,
      className: student?.classId?.className
        ? `${student.classId.className}${student.classId.section ? `-${student.classId.section}` : ""}`
        : "",
      role: user.role,
    });
  };

  for (const student of students) {
    if (student.userId) addUser(usersById.get(idOf(student.userId)), student);
    for (const link of parentLinks.filter((item) => idOf(item.studentId) === idOf(student._id))) {
      addUser(usersById.get(idOf(link.parentUserId)), student);
    }
    if (student.parentEmail) {
      const email = student.parentEmail.trim().toLowerCase();
      const matchingParent = allUsers.find((user) => user.role === "parent" && user.email?.toLowerCase() === email);
      if (matchingParent) {
        addUser(matchingParent, student);
      } else {
        const key = `email:${email}`;
        if (!recipientMap.has(key)) {
          recipientMap.set(key, {
            recipientKey: key,
            name: "Parent/guardian",
            email,
            phone: student.guardianContactNumber || student.fatherContactNumber ||
              student.motherContactNumber || "",
            studentId: student._id,
            className: student.classId?.className
              ? `${student.classId.className}${student.classId.section ? `-${student.classId.section}` : ""}`
              : "",
            role: "parent",
          });
        }
      }
    }
  }
  return [...recipientMap.values()].map((recipient) => ({ ...recipient, branchId }));
};

const getStudentsInClass = async ({ organizationId, branchId, academicYearId, classId, allowedStudentIds }) => {
  const enrollments = await StudentEnrollment.distinct("studentId", {
    organizationId,
    branchId: branchId || null,
    academicYearId,
    classId,
    status: { $in: ["enrolled", "repeated", "promoted"] },
    ...(allowedStudentIds ? { studentId: { $in: allowedStudentIds } } : {}),
  });
  if (!enrollments.length) return [];
  return Student.find({
    _id: { $in: enrollments },
    status: { $ne: "inactive" },
  }).populate("userId", "name email phone mobile role").populate("classId", "className section").lean();
};

const resolveAudience = async ({ user, audience, academicYearId, search }) => {
  const { organizationId, branchId } = tenantOf(user);
  const teacher = user.role === "teacher";
  const scope = teacher ? await getTeacherScope(user, academicYearId) : null;
  const scopedClassIds = teacher
    ? [...new Set([
      ...scope.classTeacherOf.map(idOf),
      ...scope.teachingMap.map((item) => idOf(item.classId)),
    ])]
    : null;

  if (search !== undefined) {
    const expression = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const allowedIds = teacher ? scope.allowedStudentIds : null;
    const students = await Student.find({
      ...(allowedIds ? { _id: { $in: allowedIds } } : {}),
      status: { $ne: "inactive" },
      $or: [{ admissionNo: expression }, { rollNumber: expression }],
    }).populate("userId", "name").populate("classId", "className section").limit(50).lean();
    const users = await User.find({
      role: "student",
      ...activeUserQuery,
      $or: [{ name: expression }, { email: expression }],
    }).select("_id name").limit(50).lean();
    const userIds = new Set(users.map(idOf));
    return students.filter((student) => userIds.has(idOf(student.userId?._id))).map((student) => ({
      id: idOf(student._id),
      name: student.userId?.name || "Student",
      detail: `${student.classId?.className || ""} ${student.classId?.section || ""} · ${student.admissionNo || student.rollNumber || ""}`.trim(),
    }));
  }

  if (!audience || !["all", "role", "class", "selected"].includes(audience.type)) {
    throw Object.assign(new Error("Choose a supported audience."), { status: 400 });
  }
  if (teacher && !["class", "selected"].includes(audience.type)) {
    throw Object.assign(new Error("Teachers can message only their own classes and students."), { status: 403 });
  }

  if (audience.type === "class") {
    if (!mongoose.Types.ObjectId.isValid(audience.classId)) {
      throw Object.assign(new Error("Select a valid class."), { status: 400 });
    }
    if (teacher && !scopedClassIds.includes(String(audience.classId))) {
      throw Object.assign(new Error("You can only message a class in your teaching scope."), { status: 403 });
    }
    const schoolClass = await Class.findOne({
      _id: audience.classId,
      ...(audience.section ? { section: audience.section } : {}),
    }).select("_id");
    if (!schoolClass) throw Object.assign(new Error("Class not found in the active branch."), { status: 404 });
    const students = await getStudentsInClass({
      organizationId,
      branchId,
      academicYearId,
      classId: schoolClass._id,
      allowedStudentIds: teacher ? scope.allowedStudentIds : undefined,
    });
    return getStudentRecipients(students, branchId);
  }

  if (audience.type === "selected") {
    const studentIds = [...new Set((audience.studentIds || []).map(String))];
    if (!studentIds.length || studentIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      throw Object.assign(new Error("Select at least one valid student."), { status: 400 });
    }
    if (teacher && studentIds.some((id) => !scope.allowedStudentIds.map(String).includes(id))) {
      throw Object.assign(new Error("You can only message students in your teaching scope."), { status: 403 });
    }
    const enrolledStudentIds = await StudentEnrollment.distinct("studentId", {
      organizationId,
      branchId: branchId || null,
      academicYearId,
      studentId: { $in: studentIds },
      status: { $in: ["enrolled", "repeated", "promoted"] },
    });
    const students = await Student.find({
      _id: { $in: enrolledStudentIds },
      status: { $ne: "inactive" },
    }).populate("userId", "name email phone mobile role").populate("classId", "className section").lean();
    if (students.length !== studentIds.length) {
      throw Object.assign(new Error("One or more selected students are not available in this branch."), { status: 403 });
    }
    return getStudentRecipients(students, branchId);
  }

  let userFilter = { ...activeUserQuery };
  if (audience.type === "role") {
    if (!ROLE_AUDIENCES.has(audience.role)) {
      throw Object.assign(new Error("Choose parents, students, teachers, or staff."), { status: 400 });
    }
    if (audience.role === "parents") userFilter.role = "parent";
    if (audience.role === "students") userFilter.role = "student";
    if (audience.role === "teachers") userFilter.role = "teacher";
    if (audience.role === "staff") userFilter.role = { $in: ["admin", "teacher"] };
  }
  const users = await User.find(userFilter).select("_id name email phone mobile role").lean();
  return users.map((person) => ({
    userId: person._id,
    recipientKey: `user:${idOf(person._id)}`,
    name: person.name || "School community member",
    email: person.email || "",
    phone: person.phone || person.mobile || "",
    role: person.role,
    branchId,
  }));
};

const getPreferences = async (recipients, organizationId, branchId) => {
  const ids = recipients.map((recipient) => recipient.userId).filter(Boolean);
  if (!ids.length) return new Map();
  const preferences = await ParentPreference.find({
    organizationId,
    branchId: branchId || null,
    userId: { $in: ids },
  }).lean();
  return new Map(preferences.map((item) => [idOf(item.userId), new Set(item.optedOutChannels || [])]));
};

const getQuotaSnapshot = async ({ organizationId, branchId, at = new Date() }) => {
  const subscription = await Subscription.findOne({ organizationId })
    .sort({ createdAt: -1 })
    .populate("planId", "quotas isUnlimited")
    .lean();
  const quotas = subscription?.planId?.quotas || {};
  const monthStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
  const usage = {};
  for (const channel of EXTERNAL_CHANNELS.filter((item) => item !== "email")) {
    const quotaField = channel === "sms" ? "monthlySms" : "monthlyWhatsapp";
    const used = await withTenantContext(
      { organizationId, branchId: null, organizationWide: true },
      () => DeliveryLog.countDocuments({
        organizationId,
        channel,
        quotaAt: { $gte: monthStart, $lt: monthEnd },
      }),
    );
    const limit = quotas[quotaField] ?? 1000;
    usage[channel] = { used, limit: subscription?.planId?.isUnlimited ? null : limit };
  }
  return usage;
};

const assertQuota = async ({ recipients, channels, organizationId, branchId, scheduledAt, channelCount: suppliedCounts }) => {
  const channelCount = suppliedCounts || {};
  if (!suppliedCounts) {
    for (const recipient of recipients) {
      for (const channel of channels) {
        if (channel === "email" && !recipient.email) continue;
        if (["sms", "whatsapp"].includes(channel) && !recipient.phone) continue;
        if (channel === "inApp" && !recipient.userId) continue;
        channelCount[channel] = (channelCount[channel] || 0) + 1;
      }
    }
  }
  const at = scheduledAt || new Date();
  const quota = await getQuotaSnapshot({ organizationId, branchId, at });
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const end = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
  for (const channel of ["sms", "whatsapp"]) {
    const available = quota[channel];
    const adding = channelCount[channel] || 0;
    if (available?.limit != null && available.used + adding > available.limit) {
      throw Object.assign(
        new Error(`Monthly ${channel === "sms" ? "SMS" : "WhatsApp"} quota exceeded (${available.used} of ${available.limit} used).`),
        { status: 400, code: "COMMUNICATION_QUOTA_EXCEEDED" },
      );
    }
  }
  return { channelCount, start, end };
};

const insertDeliveryLogs = async (logs) => {
  if (!logs.length) return [];
  try {
    return await DeliveryLog.insertMany(logs, { ordered: false });
  } catch (error) {
    if (error.code === 11000 || error.writeErrors?.every((item) => item.code === 11000)) return [];
    throw error;
  }
};

const queueAnnouncement = async ({ user, academicYearId, input, attachment, io = null }) => {
  const { organizationId, branchId } = tenantOf(user);
  if (input.channels !== undefined && !Array.isArray(input.channels)) {
    throw Object.assign(new Error("Channels must be selected from the available options."), { status: 400 });
  }
  if (input.status !== undefined && !["draft", "scheduled"].includes(input.status)) {
    throw Object.assign(new Error("Choose draft or scheduled status."), { status: 400 });
  }
  const channels = [...new Set(["inApp", ...(input.channels || [])])];
  if (channels.some((channel) => !CHANNELS.includes(channel))) {
    throw Object.assign(new Error("Choose valid communication channels."), { status: 400 });
  }
  const recipients = await resolveAudience({
    user,
    audience: input.audience,
    academicYearId,
  });
  if (!recipients.length) throw Object.assign(new Error("This audience has no active recipients."), { status: 400 });

  const preferences = await getPreferences(recipients, organizationId, branchId);
  const eligibleRecipients = recipients.filter((recipient) => channels.some((channel) => {
    const blockedChannels = recipient.userId ? preferences.get(idOf(recipient.userId)) : null;
    return channel === "inApp" ? Boolean(recipient.userId) :
      !blockedChannels?.has(channel) &&
      (channel === "email" ? Boolean(recipient.email) : Boolean(recipient.phone));
  }));
  const eligibleCounts = {};
  for (const recipient of eligibleRecipients) {
    const blockedChannels = recipient.userId ? preferences.get(idOf(recipient.userId)) : null;
    for (const channel of channels) {
      if (channel !== "inApp" && blockedChannels?.has(channel)) continue;
      if (channel === "email" && !recipient.email) continue;
      if (["sms", "whatsapp"].includes(channel) && !recipient.phone) continue;
      if (channel === "inApp" && !recipient.userId) continue;
      eligibleCounts[channel] = (eligibleCounts[channel] || 0) + 1;
    }
  }
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : new Date();
  if (Number.isNaN(scheduledAt.getTime())) {
    throw Object.assign(new Error("Enter a valid schedule date and time."), { status: 400 });
  }
  const isDraft = input.status === "draft";
  if (!isDraft) await assertQuota({
    recipients: eligibleRecipients,
    channels,
    organizationId,
    branchId,
    scheduledAt,
    channelCount: eligibleCounts,
  });

  const announcement = await Announcement.create({
    organizationId,
    branchId,
    academicYearId: academicYearId || null,
    title: input.title.trim(),
    body: input.body.trim(),
    category: input.category || "announcement",
    audience: input.audience,
    channels,
    scheduledAt: isDraft ? null : scheduledAt,
    status: isDraft ? "draft" : "scheduled",
    createdBy: user.id,
    ...(attachment && {
      attachment: {
        filename: attachment.filename,
        originalName: attachment.originalname,
        mimetype: attachment.mimetype,
        size: attachment.size,
      },
    }),
  });
  if (!isDraft) {
    const docs = [];
    for (const recipient of eligibleRecipients) {
      const preference = recipient.userId ? preferences.get(idOf(recipient.userId)) : null;
      const variables = {
        studentName: recipient.studentName || recipient.name,
        className: recipient.className || "",
        date: todayDateKey(scheduledAt),
        amount: input.amount || "",
        schoolName: user.schoolName || "School",
      };
      for (const channel of channels) {
        if (channel === "inApp" && recipient.userId) {
          docs.push({
            organizationId,
            branchId,
            academicYearId: academicYearId || null,
            announcementId: announcement._id,
            recipientId: recipient.userId,
            recipientRole: recipient.role || "",
            recipientKey: recipient.recipientKey,
            recipientName: recipient.name,
            channel,
            notificationCategory: "announcement",
            title: announcement.title,
            content: renderTemplate(announcement.body, variables),
            status: "queued",
            quotaAt: scheduledAt,
            nextAttemptAt: scheduledAt,
          });
          continue;
        }
        if (channel === "inApp" || preference?.has(channel)) continue;
        const address = channel === "email" ? recipient.email : recipient.phone;
        if (!address) continue;
        docs.push({
          organizationId,
          branchId,
          academicYearId: academicYearId || null,
          announcementId: announcement._id,
          recipientId: recipient.userId || null,
          recipientRole: recipient.role || "",
          recipientKey: recipient.recipientKey,
          recipientName: recipient.name,
          recipientAddress: address,
          channel,
          notificationCategory: "announcement",
          title: announcement.title,
          content: renderTemplate(announcement.body, variables),
          status: "queued",
          quotaAt: scheduledAt,
          nextAttemptAt: scheduledAt,
        });
      }
    }
    await insertDeliveryLogs(docs);
    if (scheduledAt <= new Date()) await processDeliveryQueue({ organizationId, branchId, limit: 50, io });
  }
  const quota = await getQuotaSnapshot({ organizationId, branchId, at: scheduledAt });
  return { announcement, recipientCount: eligibleRecipients.length, quota };
};

const processDeliveryLog = async (log, {
  provider = sendWithProvider,
  inApp = createUserNotifications,
  retryDelayMs = 1000,
  io = null,
} = {}) => {
  log.attempts = (Number(log.attempts) || 0) + 1;
  let unavailableReason = "";
  try {
    if (log.channel === "inApp") {
      if (!log.recipientId) throw new Error("In-app recipient account is unavailable.");
      await inApp({
        recipientIds: [log.recipientId],
        category: log.notificationCategory || "announcement",
        title: log.title,
        message: log.content,
        link: log.link || (log.announcementId
          ? ["parent", "student"].includes(String(log.recipientRole || "").toLowerCase())
            ? "/portal/notifications"
            : `/communication?announcement=${log.announcementId}`
          : ""),
        organizationId: log.organizationId,
        branchId: log.branchId,
        io,
      });
      log.provider = "in-app";
    } else {
      const result = await provider({
        channel: log.channel,
        to: log.recipientAddress,
        subject: log.title,
        body: log.content,
        organizationId: log.organizationId,
        branchId: log.branchId,
      });
      log.provider = result.provider || "mock";
      if (result.unavailable) unavailableReason = result.reason || "Provider unavailable; mock delivery was used.";
    }
    log.status = "delivered";
    log.error = "";
    log.info = unavailableReason;
    log.deliveredAt = new Date();
    log.lockedAt = null;
  } catch (error) {
    log.error = String(error.message || "Delivery failed").slice(0, 1000);
    log.lockedAt = null;
    if ((Number(log.retryCount) || 0) < 3) {
      log.retryCount = (Number(log.retryCount) || 0) + 1;
      log.status = "queued";
      log.nextAttemptAt = new Date(Date.now() + retryDelayMs * (2 ** (log.retryCount - 1)));
    } else {
      log.status = "failed";
    }
  }
  await log.save();
  return log;
};

const refreshAnnouncementStatuses = async (logs) => {
  const announcementIds = [...new Set(logs.map((log) => idOf(log.announcementId)).filter(Boolean))];
  for (const announcementId of announcementIds) {
    const announcement = await Announcement.findById(announcementId);
    if (!announcement) continue;
    const [queued, failed] = await Promise.all([
      DeliveryLog.countDocuments({ announcementId, status: "queued" }),
      DeliveryLog.countDocuments({ announcementId, status: "failed" }),
    ]);
    if (queued === 0) {
      announcement.status = failed ? "failed" : "sent";
      announcement.sentAt = new Date();
      await announcement.save();
    }
  }
};

const processDeliveryQueue = async ({ organizationId, branchId, limit = 50, provider, retryDelayMs, io = null } = {}) => {
  const now = new Date();
  const filter = {
    status: "queued",
    nextAttemptAt: { $lte: now },
    $or: [{ lockedAt: null }, { lockedAt: { $lt: new Date(now.getTime() - 5 * 60 * 1000) } }],
    ...(organizationId && { organizationId }),
    ...(branchId !== undefined && { branchId: branchId || null }),
  };
  const pending = await DeliveryLog.find(filter).sort({ nextAttemptAt: 1, createdAt: 1 }).limit(Math.min(100, limit)).lean();
  const processed = [];
  for (const item of pending) {
    const claimed = await DeliveryLog.findOneAndUpdate(
      { _id: item._id, ...filter },
      { $set: { lockedAt: new Date() } },
      { new: true },
    );
    if (!claimed) continue;
    processed.push(await processDeliveryLog(claimed, {
      ...(provider && { provider }),
      ...(retryDelayMs !== undefined && { retryDelayMs }),
      io,
    }));
  }
  await refreshAnnouncementStatuses(processed);
  return processed;
};

const queueAutomaticAlert = async ({
  organizationId,
  branchId,
  academicYearId = null,
  key,
  alertKey,
  recipients,
  title,
  variables = {},
  channels,
  externalOnly = false,
  link = "",
  io = null,
}) => {
  if (!recipients?.length) return { queued: 0, disabled: false };
  const alert = (await getCommunicationSettings(organizationId, branchId))
    .find((item) => item.key === key);
  if (!alert?.enabled) return { queued: 0, disabled: true };
  const activeChannels = externalOnly
    ? (alert.channels || []).filter((channel) => channel !== "inApp")
    : channels || alert.channels || [];
  if (!activeChannels.length) return { queued: 0, announcementId: null };
  const normalizedRecipients = recipients.map((recipient) => typeof recipient === "string"
    ? { userId: recipient, recipientKey: `user:${recipient}` }
    : recipient);
  const preferences = await getPreferences(normalizedRecipients, organizationId, branchId);
  const quotaFailures = new Map();
  for (const channel of ["sms", "whatsapp"]) {
    if (!activeChannels.includes(channel)) continue;
    try {
      await assertQuota({
        recipients: normalizedRecipients,
        channels: [channel],
        organizationId,
        branchId,
      });
    } catch (error) {
      if (error.code !== "COMMUNICATION_QUOTA_EXCEEDED") throw error;
      quotaFailures.set(channel, error.message);
    }
  }
  const deliverableChannels = activeChannels.filter((channel) => !quotaFailures.has(channel));
  let announcement = alertKey
    ? await Announcement.findOne({ organizationId, branchId: branchId || null, alertKey })
    : null;
  if (!announcement) {
    announcement = await Announcement.create({
      organizationId,
      branchId: branchId || null,
      academicYearId,
      title: title || key.replace(/_/g, " "),
      body: alert.body || ALERT_DEFAULTS[key]?.body || "",
      category: "automatic",
      audience: { type: "selected" },
      channels: activeChannels,
      scheduledAt: new Date(),
      status: "scheduled",
      ...(alertKey ? { alertKey } : {}),
      createdBy: null,
    });
  }
  const logs = [];
  for (const recipient of normalizedRecipients) {
    const recipientKey = recipient.recipientKey ||
      (recipient.userId ? `user:${idOf(recipient.userId)}` : `email:${recipient.email || ""}`);
    const preference = recipient.userId ? preferences.get(idOf(recipient.userId)) : null;
    const body = renderTemplate(alert.body || ALERT_DEFAULTS[key]?.body || "", {
      ...variables,
      studentName: recipient.studentName || recipient.name || variables.studentName || "",
      className: recipient.className || variables.className || "",
    });
    for (const channel of deliverableChannels) {
      if (channel !== "inApp" && preference?.has(channel)) continue;
      const address = channel === "email" ? recipient.email : recipient.phone;
      if (channel !== "inApp" && !address) continue;
      if (channel === "inApp" && !recipient.userId) continue;
      logs.push({
        organizationId,
        branchId: branchId || null,
        academicYearId,
        announcementId: announcement._id,
        recipientId: recipient.userId || null,
        recipientRole: recipient.role || "",
        recipientKey,
        recipientName: recipient.name || "",
        ...(address && { recipientAddress: address }),
        channel,
        notificationCategory: notificationCategoryForAlert(key),
        link,
        title: announcement.title,
        content: body,
        status: "queued",
        quotaAt: new Date(),
        nextAttemptAt: new Date(),
        ...(alertKey && {
          alertKey: `${alertKey}:${idOf(recipient.studentId)}:${recipientKey}:${channel}`,
        }),
      });
    }
    for (const [channel, message] of quotaFailures) {
      const preference = recipient.userId ? preferences.get(idOf(recipient.userId)) : null;
      if (preference?.has(channel) || !recipient.phone) continue;
      logs.push({
        organizationId,
        branchId: branchId || null,
        academicYearId,
        announcementId: announcement._id,
        recipientId: recipient.userId || null,
        recipientRole: recipient.role || "",
        recipientKey,
        recipientName: recipient.name || "",
        recipientAddress: recipient.phone,
        channel,
        notificationCategory: notificationCategoryForAlert(key),
        link,
        title: announcement.title,
        content: renderTemplate(alert.body || ALERT_DEFAULTS[key]?.body || "", {
          ...variables,
          studentName: recipient.name || variables.studentName || "",
        }),
        status: "failed",
        error: message,
        quotaAt: new Date(),
        nextAttemptAt: new Date(),
      });
    }
  }
  const inserted = await insertDeliveryLogs(logs);
  if (io) await processDeliveryQueue({ organizationId, branchId, io });
  return { queued: inserted.length, announcementId: announcement._id };
};

const getClassRecipients = async ({ organizationId, branchId, academicYearId, classId }) => {
  const students = await getStudentsInClass({ organizationId, branchId, academicYearId, classId });
  return getStudentRecipients(students, branchId);
};

const runDailyCommunicationAlerts = async (at = new Date()) => {
  const organizations = await Organization.find({ status: "active" }).select("_id").lean();
  const startTomorrow = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate() + 1));
  const endTomorrow = new Date(startTomorrow.getTime() + 24 * 60 * 60 * 1000);
  const todayStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  let queued = 0;
  for (const organization of organizations) {
    const branches = await Branch.find({ organizationId: organization._id, status: "active" }).select("_id").lean();
    for (const branch of branches) {
      await withTenantContext(
        { organizationId: organization._id, branchId: branch._id },
        async () => {
          const academicYear = await AcademicYear.findOne({
            organizationId: organization._id,
            isCurrent: true,
            isCanonical: { $ne: false },
          }).select("_id").lean();
          if (!academicYear) return;
          const dueFees = await Fee.find({
            organizationId: organization._id,
            branchId: branch._id,
            academicYearId: academicYear._id,
            dueDate: { $gte: startTomorrow, $lt: endTomorrow },
          }).populate({ path: "studentId", populate: [{ path: "userId", select: "name email phone mobile role" }, { path: "classId", select: "className section" }] }).lean();
          const overdueFees = await Fee.find({
            organizationId: organization._id,
            branchId: branch._id,
            academicYearId: academicYear._id,
            dueDate: { $lt: todayStart },
          }).populate({ path: "studentId", populate: [{ path: "userId", select: "name email phone mobile role" }, { path: "classId", select: "className section" }] }).lean();
          for (const [fees, key, alertKeyPrefix] of [
            [dueFees, "fee_due_soon", "fee-due-soon"],
            [overdueFees, "fee_overdue", "fee-overdue"],
          ]) {
            for (const fee of fees) {
              const balance = Number(fee.amount) - (fee.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
              if (balance <= 0 || !fee.studentId) continue;
              const recipients = await getStudentRecipients([fee.studentId], branch._id);
              queued += (await queueAutomaticAlert({
                organizationId: organization._id,
                branchId: branch._id,
                academicYearId: fee.academicYearId,
                key,
                alertKey: `${alertKeyPrefix}:${fee._id}`,
                recipients,
                title: key === "fee_overdue" ? "Overdue fee reminder" : "Upcoming fee due",
                variables: { amount: `${fee.currency || "INR"} ${balance.toFixed(2)}` },
              })).queued;
            }
          }
          const assignments = await PortalAssignment.find({
            organizationId: organization._id,
            branchId: branch._id,
            academicYearId: academicYear._id,
            dueDate: { $gte: startTomorrow, $lt: endTomorrow },
          }).populate("classId", "className section").lean();
          for (const assignment of assignments) {
            const recipients = await getClassRecipients({
              organizationId: organization._id,
              branchId: branch._id,
              academicYearId: assignment.academicYearId,
              classId: assignment.classId?._id,
            });
            queued += (await queueAutomaticAlert({
              organizationId: organization._id,
              branchId: branch._id,
              academicYearId: assignment.academicYearId,
              key: "classwork_due_tomorrow",
              alertKey: `classwork-due-tomorrow:${assignment._id}`,
              recipients,
              title: "Classwork due tomorrow",
              variables: { className: assignment.classId?.className || "" },
            })).queued;
          }
        },
      );
    }
  }
  return queued;
};

module.exports = {
  ALERT_DEFAULTS,
  CHANNELS,
  assertQuota,
  getClassRecipients,
  getCommunicationSettings,
  ensureCommunicationDefaults,
  ensureCommunicationDefaultsForOrganization,
  getStudentRecipients,
  getQuotaSnapshot,
  insertDeliveryLogs,
  processDeliveryLog,
  processDeliveryQueue,
  queueAnnouncement,
  queueAutomaticAlert,
  renderTemplate,
  resolveAudience,
  runDailyCommunicationAlerts,
};
