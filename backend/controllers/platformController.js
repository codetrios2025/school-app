require("../plugins/registerTenantPlugin");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const Organization = require("../models/Organization");
const Branch = require("../models/Branch");
const Plan = require("../models/Plan");
const Subscription = require("../models/Subscription");
const PlatformInvoice = require("../models/PlatformInvoice");
const PlatformUser = require("../models/PlatformUser");
const PlatformRole = require("../models/PlatformRole");
const SupportTicket = require("../models/SupportTicket");
const ModuleCatalog = require("../models/ModuleCatalog");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const AuditEntry = require("../models/AuditEntry");
const DataOperationJob = require("../models/DataOperationJob");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const SchoolSettings = require("../models/SchoolSettings");
const Notification = require("../models/Notification");
const PlanChangeRequest = require("../models/PlanChangeRequest");
const AcademicYear = require("../models/AcademicYear");
const Role = require("../models/Role");
const User = require("../models/User");
const Student = require("../models/Student");
const DeliveryLog = require("../models/DeliveryLog");
const CommunicationAlertSetting = require("../models/CommunicationAlertSetting");
const CommunicationSettings = require("../models/CommunicationSettings");
const CommunicationTemplate = require("../models/CommunicationTemplate");
const { withTenantContext } = require("../plugins/tenantScope");
const { sendEmail } = require("../utils/sendEmail");
const { buildInvoicePdf } = require("../utils/platformInvoicePdf");
const { MODULES } = require("../constants/rolePermissions");
const {
  PLATFORM_ACTIONS,
  PLATFORM_MENU_ITEMS,
  PLATFORM_ROLE_DEFINITIONS,
  PLATFORM_PERMISSION_KEYS,
} = require("../constants/platformPermissions");
const { ManualPaymentAdapter } = require("../services/paymentGateway");
const {
  ensureCommunicationDefaults,
  ensureCommunicationDefaultsForOrganization,
} = require("../services/communication");
const { currentSchoolAcademicYear } = require("../utils/schoolAcademicYear");
const { validateEmail, validateEntityName, validateName, validatePhone } = require("../utils/contactValidation");
const {
  createUserNotifications,
  getTenantTicketRecipientIds,
} = require("../services/userNotifications");
const manualPaymentAdapter = new ManualPaymentAdapter();
const ensurePlanCommunicationDefaults = async (plan) => {
  if (!plan?.includedModules?.includes("communication")) return;
  const organizationIds = await Subscription.distinct("organizationId", { planId: plan._id });
  for (const organizationId of organizationIds) {
    await ensureCommunicationDefaultsForOrganization(organizationId);
  }
};
const escapeHtml = (value) => String(value)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

const respond = (res, data, status = 200) =>
  res.status(status).json({ success: true, data });

const cleanupOrganizationSetup = async (organizationId) => {
  const cleanupOperations = [
    ["users", () => User.deleteMany({ organizationId })],
    ["subscriptions", () => Subscription.deleteMany({ organizationId })],
    ["academic years", () => AcademicYear.deleteMany({ organizationId })],
    ["school settings", () => SchoolSettings.deleteMany({ organizationId })],
    ["branches", () => Branch.deleteMany({ organizationId })],
    ["roles", () => Role.deleteMany({ organizationId })],
    ["communication templates", () => CommunicationTemplate.deleteMany({ organizationId })],
    ["communication alert settings", () => CommunicationAlertSetting.deleteMany({ organizationId })],
    ["communication settings", () => CommunicationSettings.deleteMany({ organizationId })],
    ["organization", () => Organization.deleteOne({ _id: organizationId })],
  ];
  const failures = [];
  for (const [label, cleanup] of cleanupOperations) {
    try {
      await cleanup();
    } catch (error) {
      failures.push({ label, message: error.message });
    }
  }
  return failures;
};

const writeAudit = (req, action, targetType, targetId, organizationId = null, details = {}) =>
  PlatformAuditLog.create({
    actorId: req.user.id,
    actorEmail: req.user.email,
    actorRole: req.user.role,
    action,
    targetType,
    targetId: String(targetId || ""),
    organizationId,
    ip: req.ip,
    details,
  });

const getPlanForOrganization = async (organizationId) => {
  const subscription = await Subscription.findOne({ organizationId })
    .sort({ createdAt: -1 })
    .lean();
  const plan = subscription?.planId ? await Plan.findById(subscription.planId).lean() : null;
  return { subscription, plan };
};

const addBillingCycle = (date, billingCycle) => {
  const result = new Date(date);
  const day = result.getDate();
  if (billingCycle === "yearly") {
    result.setDate(1);
    result.setFullYear(result.getFullYear() + 1);
    result.setMonth(result.getMonth(), Math.min(day, new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()));
    return result;
  }
  result.setDate(1);
  result.setMonth(result.getMonth() + 1);
  result.setDate(Math.min(day, new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()));
  return result;
};

const subscriptionStatusForDisplay = (subscription) => {
  if (
    subscription?.endDate &&
    ["active", "trial", "past_due"].includes(subscription.status) &&
    new Date(subscription.endDate) < new Date()
  ) return "expired";
  return subscription?.status || "active";
};

const sendInvoiceNotice = async (invoice, organization, isPaymentReceived = false) => {
  const context = {
    organizationId: organization._id,
    branchId: null,
    organizationWide: true,
  };
  const delivery = {};
  let admins = [];
  try {
    admins = await withTenantContext(context, () =>
      User.find({ organizationId: organization._id, role: "admin", status: "active" })
        .select("_id email name")
        .lean(),
    );
  } catch (error) {
    delivery.adminLookup = { succeeded: false, error: error.message };
  }
  const recipient = invoice.billingEmail || organization.contactEmail || admins[0]?.email;
  const pdf = buildInvoicePdf(invoice, organization.name);
  if (recipient) {
    try {
      await sendEmail({
        to: recipient,
        subject: isPaymentReceived
          ? `Payment received for invoice ${invoice.invoiceNumber}`
          : `Invoice ${invoice.invoiceNumber} from EduSmart`,
        html: `<p>Dear ${String(organization.contactName || admins[0]?.name || "Customer").replace(/[&<>"]/g, "")},</p><p>${isPaymentReceived ? "We have received your payment." : "Please find your invoice attached."}</p><p>Invoice ${invoice.invoiceNumber}: ${invoice.currency} ${Number(invoice.total).toFixed(2)} (${invoice.status}).</p>`,
        attachments: [{
          filename: `${invoice.invoiceNumber}.pdf`,
          content: pdf,
          contentType: "application/pdf",
        }],
      });
      delivery.email = { sent: true, recipient };
    } catch (error) {
      delivery.email = { sent: false, recipient, error: error.message };
    }
  } else {
    delivery.email = { sent: false, error: "No organization billing or administrator email is available." };
  }

  if (admins.length) {
    try {
      await withTenantContext(context, () => Notification.create({
        title: isPaymentReceived ? "Payment received" : "New invoice",
        message: isPaymentReceived
          ? `Payment for invoice ${invoice.invoiceNumber} was recorded (${invoice.currency} ${Number(invoice.total).toFixed(2)}).`
          : `Invoice ${invoice.invoiceNumber} is ready (${invoice.currency} ${Number(invoice.total).toFixed(2)}).`,
        type: "individual",
        recipients: admins.map((admin) => admin._id),
      }));
      delivery.notification = { created: true, recipientCount: admins.length };
    } catch (error) {
      delivery.notification = { created: false, error: error.message };
    }
  } else {
    delivery.notification = {
      created: false,
      error: delivery.adminLookup?.error || "No active organization administrators were found.",
    };
  }
  return delivery;
};

const normalizeSlug = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);

const countBranchData = async (branchId) => {
  const modelNames = [
    "User", "Role", "Class", "Subject", "Student", "TeacherAssignment",
    "Attendance", "Fee", "Notification", "AttendanceSettings", "Exam",
    "ExamType", "ExamSchedule", "GradingScheme", "Mark", "ExamResult",
    "StudentEnrollment", "PromotionHistory", "PeriodTemplate",
    "TimetableEntry", "Substitution", "ParentStudentLink",
    "PortalAssignment", "SchoolSettings",
  ];
  const entries = await Promise.all(modelNames.map(async (modelName) => {
    const Model = require(`../models/${modelName}`);
    const count = await Model.collection.countDocuments({
      $or: [
        { branchId },
        { schoolId: branchId },
        ...(modelName === "User" ? [{ branchIds: branchId }] : []),
      ],
    });
    return [modelName, count];
  }));
  return Object.fromEntries(entries.filter(([, count]) => count > 0));
};

exports.dashboard = async (req, res) => {
  const [organizations, branches, subscriptions, overdueInvoices, openTickets, totalStudents, totalTeachers, growthRows, revenueRows] =
    await Promise.all([
      Organization.countDocuments({ deletedAt: null }),
      Branch.countDocuments({}),
      Subscription.find({}).select("status planId startDate endDate").lean(),
      PlatformInvoice.countDocuments({ status: "overdue" }),
      SupportTicket.countDocuments({ status: { $in: ["open", "in_progress"] } }),
      Student.countDocuments({}),
      User.countDocuments({ role: "teacher" }),
      Organization.aggregate([
        { $match: { createdAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1) } } },
        { $group: { _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
      ]),
      PlatformInvoice.aggregate([
        { $match: { status: "paid", paidAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1) } } },
        { $group: { _id: { year: { $year: "$paidAt" }, month: { $month: "$paidAt" } }, amount: { $sum: "$total" } } },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
      ]),
    ]);
  const now = new Date();
  const subscriptionCounts = subscriptions.reduce((counts, item) => {
    if (item.endDate && item.endDate < now) {
      counts.expired = (counts.expired || 0) + 1;
    } else {
      counts[item.status] = (counts[item.status] || 0) + 1;
    }
    return counts;
  }, {});
  const activePlans = await Promise.all(
    subscriptions
      .filter((item) => item.status === "active" && (!item.endDate || item.endDate >= now))
      .map((item) => Plan.findById(item.planId).select("price billingCycle").lean()),
  );
  const mrr = activePlans.reduce(
    (total, plan) => total + (plan ? plan.price / (plan.billingCycle === "yearly" ? 12 : 1) : 0),
    0,
  );
  return respond(res, {
    organizations,
    branches,
    subscriptions: {
      active: subscriptionCounts.active || 0,
      trial: subscriptionCounts.trial || 0,
      expired: subscriptionCounts.expired || 0,
      pastDue: subscriptionCounts.past_due || 0,
      suspended: subscriptionCounts.suspended || 0,
    },
    mrr,
    totalStudents,
    totalTeachers,
    overdueInvoices,
    openTickets,
    monthlyGrowth: growthRows,
    monthlyRevenue: revenueRows,
  });
};

exports.reports = async (req, res) => {
  const organizations = await Organization.find({ deletedAt: null }).select("name createdAt").lean();
  const subscriptions = await Subscription.find({}).populate("planId", "name").lean();
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const messageUsage = await DeliveryLog.aggregate([
    {
      $match: {
        organizationId: { $in: organizations.map((organization) => organization._id) },
        channel: { $in: ["sms", "whatsapp"] },
        quotaAt: { $gte: monthStart, $lt: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)) },
      },
    },
    { $group: { _id: { organizationId: "$organizationId", channel: "$channel" }, count: { $sum: 1 } } },
  ]);
  const messageUsageByOrganization = new Map();
  for (const item of messageUsage) {
    const organizationId = String(item._id.organizationId);
    const usage = messageUsageByOrganization.get(organizationId) || { sms: 0, whatsapp: 0 };
    usage[item._id.channel] = item.count;
    messageUsageByOrganization.set(organizationId, usage);
  }
  const usage = await Promise.all(organizations.map(async (organization) => {
    const [branchCount, studentCount, teacherCount] = await Promise.all([
      Branch.countDocuments({ organizationId: organization._id }),
      Student.countDocuments({ organizationId: organization._id }),
      User.countDocuments({ organizationId: organization._id, role: "teacher" }),
    ]);
    return {
      organization: organization.name,
      branches: branchCount,
      students: studentCount,
      teachers: teacherCount,
      communication: messageUsageByOrganization.get(String(organization._id)) || { sms: 0, whatsapp: 0 },
    };
  }));
  const planDistribution = subscriptions.reduce((counts, subscription) => {
    const name = subscription.planId?.name || "Unknown";
    counts[name] = (counts[name] || 0) + 1;
    return counts;
  }, {});
  const expiringSubscriptions = subscriptions
    .filter((subscription) =>
      subscription.endDate &&
      subscription.endDate >= new Date() &&
      subscription.endDate <= new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    )
    .map((subscription) => ({
      organization: organizations.find((item) => String(item._id) === String(subscription.organizationId))?.name || "Unknown",
      plan: subscription.planId?.name || "Unknown",
      status: subscription.status,
      endDate: subscription.endDate,
    }));
  const report = {
    organizationGrowth: organizations.map(({ name, createdAt }) => ({ organization: name, createdAt })),
    planDistribution,
    usage,
    expiringSubscriptions,
  };
  if (req.query.format === "csv") {
    const rows = [
      ["Organization", "Branches", "Students", "Teachers"],
      ...usage.map((row) => [row.organization, row.branches, row.students, row.teachers]),
    ];
    const csv = rows.map((row) =>
      row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(","),
    ).join("\r\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="platform-usage-report.csv"');
    return res.send(csv);
  }
  return respond(res, report);
};

exports.listOrganizations = async (req, res) => {
  const organizations = await Organization.find({ deletedAt: null }).sort({ createdAt: -1 }).lean();
  const data = await Promise.all(organizations.map(async (organization) => {
    const [branchCount, subscription, studentCount, mainBranch] = await Promise.all([
      Branch.countDocuments({ organizationId: organization._id }),
      Subscription.findOne({ organizationId: organization._id }).sort({ createdAt: -1 }).populate("planId", "name price currency billingCycle trialDays isSystem").lean(),
      Student.countDocuments({ organizationId: organization._id }),
      Branch.findOne({ organizationId: organization._id, isMain: true }).select("address").lean(),
    ]);
    return {
      ...organization,
      status: ["active", "suspended"].includes(organization.status) ? organization.status : "active",
      billingAddress: mainBranch?.address || "",
      branchCount,
      subscription: subscription
        ? { ...subscription, status: subscriptionStatusForDisplay(subscription) }
        : null,
      studentCount,
    };
  }));
  return respond(res, data);
};

exports.getOrganizationDetails = async (req, res) => {
  const organization = await Organization.findOne({ _id: req.params.id, deletedAt: null }).lean();
  if (!organization) {
    return res.status(404).json({ success: false, message: "Organization not found" });
  }
  const [branches, subscription, roles, studentCount, teacherCount, users] =
    await Promise.all([
      Branch.find({ organizationId: organization._id }).sort({ createdAt: 1 }).lean(),
      Subscription.findOne({ organizationId: organization._id })
        .sort({ createdAt: -1 })
        .populate("planId", "name price currency billingCycle trialDays")
        .lean(),
      Role.find({ organizationId: organization._id })
        .select("name description permissions isSystem")
        .sort({ name: 1 })
        .lean(),
      Student.countDocuments({ organizationId: organization._id }),
      User.countDocuments({ organizationId: organization._id, role: "teacher" }),
      User.countDocuments({ organizationId: organization._id }),
    ]);
  return respond(res, {
    ...organization,
    status: ["active", "suspended"].includes(organization.status) ? organization.status : "active",
    branches,
    subscription: subscription
      ? { ...subscription, status: subscriptionStatusForDisplay(subscription) }
      : null,
    roles,
    usage: { branches: branches.length, students: studentCount, teachers: teacherCount, users },
  });
};

exports.createOrganization = async (req, res) => {
  const { name, contactEmail, contactName, planId } = req.body;
  if (!name || !contactEmail || !req.body.adminName || !req.body.adminEmail || !["group", "independent"].includes(req.body.type)) {
    return res.status(400).json({ success: false, message: "Organization name, contact email, type, and first admin details are required" });
  }
  const fieldError = [
    validateEntityName(name, "Organization name"),
    req.body.branchName !== undefined ? validateEntityName(req.body.branchName, "Branch name") : null,
    validateName(contactName, "Contact name", true),
    validateEmail(contactEmail, "Contact email"),
    validatePhone(req.body.contactPhone || "", "Contact phone", true),
    validateName(req.body.adminName, "First admin name"),
    validateEmail(req.body.adminEmail, "First admin email"),
  ].find(Boolean);
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  if (!planId || !mongoose.Types.ObjectId.isValid(planId)) {
    return res.status(400).json({ success: false, message: "Choose an active plan for this organization." });
  }
  const email = String(req.body.adminEmail).trim().toLowerCase();
  if (await User.exists({ email })) {
    return res.status(409).json({ success: false, message: "An account already uses this admin email" });
  }
  const plan = await Plan.findOne({
    _id: planId,
    isActive: true,
    isSystem: { $ne: true },
    name: { $not: /^Legacy Unlimited/i },
  });
  if (!plan) return res.status(400).json({ success: false, message: "Choose an active, non-system plan." });
  const slugBase = normalizeSlug(req.body.slug || name);
  let slug = slugBase || `organization-${Date.now()}`;
  let suffix = 1;
  while (await Organization.exists({ slug })) slug = `${slugBase}-${suffix++}`;

  const organization = await Organization.create({
    name,
    slug,
    type: req.body.type,
    status: "active",
    contactName,
    contactEmail,
    contactPhone: req.body.contactPhone,
    createdBy: req.user.id,
  });
  try {
    const { seedSystemRoles } = require("../seeds/roleSeed");
    await seedSystemRoles(organization._id);
    const branch = await Branch.create({
      organizationId: organization._id,
      name: req.body.branchName || "Main Campus",
      slug: "main-campus",
      address: req.body.branchAddress,
      status: "active",
      isMain: true,
    });
    await ensureCommunicationDefaults(organization._id, branch._id);
    await withTenantContext(
      { organizationId: organization._id, branchId: branch._id },
      () => SchoolSettings.create({ key: "school", schoolName: name }),
    );
    const academicYear = currentSchoolAcademicYear();
    await AcademicYear.create({
      ...academicYear,
      organizationId: organization._id,
      branchId: null,
      schoolId: null,
      isCurrent: true,
      status: "active",
      isCanonical: true,
    });
    const startDate = new Date();
    const isTrial = plan.trialDays > 0;
    const endDate = isTrial
      ? new Date(startDate.getTime() + plan.trialDays * 24 * 60 * 60 * 1000)
      : addBillingCycle(startDate, plan.billingCycle);
    const subscription = await Subscription.create({
      organizationId: organization._id,
      planId: plan._id,
      status: isTrial ? "trial" : "active",
      startDate,
      endDate,
      trialEndsAt: isTrial ? endDate : undefined,
      renewsAt: endDate,
    });
    const orgAdminRole = await Role.findOne({
      name: "Org Admin",
      isSystem: true,
      organizationId: organization._id,
      schoolId: null,
    }).select("_id");
    if (!orgAdminRole) {
      const error = new Error("Org Admin role could not be seeded for this organization.");
      error.status = 503;
      throw error;
    }
    const temporaryPassword = crypto.randomBytes(9).toString("base64url");
    const admin = await User.create({
      name: req.body.adminName,
      email,
      password: temporaryPassword,
      role: "admin",
      roleId: orgAdminRole._id,
      organizationId: organization._id,
      branchId: branch._id,
      schoolId: branch._id,
      mustChangePassword: true,
    });
    await writeAudit(req, "organization.created", "Organization", organization._id, organization._id, {
      branchId: String(branch._id),
      adminId: String(admin._id),
      subscriptionId: String(subscription._id),
    });
    return respond(res, {
      organization,
      branch,
      academicYear,
      subscription,
      firstAdmin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        temporaryPassword,
      },
    }, 201);
  } catch (error) {
    const cleanupFailures = await cleanupOrganizationSetup(organization._id);
    if (cleanupFailures.length) {
      console.error("Organization setup rollback was incomplete:", {
        organizationId: String(organization._id),
        failures: cleanupFailures,
      });
    }
    if (error.status) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    throw error;
  }
};

exports.updateOrganization = async (req, res) => {
  const organization = await Organization.findOne({ _id: req.params.id, deletedAt: null });
  if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
  const allowedFields = ["name", "contactName", "contactEmail", "contactPhone", "logoUrl", "type", "status", "moduleOverrides"];
  const fieldError = [
    req.body.name !== undefined ? validateEntityName(req.body.name, "Organization name") : null,
    req.body.contactName !== undefined ? validateName(req.body.contactName, "Contact name", true) : null,
    req.body.contactEmail !== undefined ? validateEmail(req.body.contactEmail, "Contact email") : null,
    req.body.contactPhone !== undefined ? validatePhone(req.body.contactPhone, "Contact phone", true) : null,
  ].find(Boolean);
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  if (Object.prototype.hasOwnProperty.call(req.body, "moduleOverrides")) {
    if (!Array.isArray(req.body.moduleOverrides)) {
      return res.status(400).json({ success: false, message: "Module overrides must be an array" });
    }
    const knownModules = new Set(await ModuleCatalog.distinct("key"));
    const invalidOverride = req.body.moduleOverrides.find((override) =>
      !knownModules.has(override.module) || typeof override.enabled !== "boolean",
    );
    if (invalidOverride) {
      return res.status(400).json({ success: false, message: "Each module override needs a known module and a boolean enabled value" });
    }
    const overrideKeys = req.body.moduleOverrides.map((override) => override.module);
    if (new Set(overrideKeys).size !== overrideKeys.length) {
      return res.status(400).json({ success: false, message: "Module overrides must not contain duplicate modules" });
    }
  }
  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) organization[field] = req.body[field];
  }
  await organization.save();
  if (Array.isArray(organization.moduleOverrides) &&
    organization.moduleOverrides.some((item) => item.module === "communication" && item.enabled)) {
    await ensureCommunicationDefaultsForOrganization(organization._id);
  }
  await writeAudit(req, `organization.${req.body.status || "updated"}`, "Organization", organization._id, organization._id);
  return respond(res, organization);
};

exports.deleteOrganization = async (req, res) => {
  const organization = await Organization.findOne({ _id: req.params.id, deletedAt: null });
  if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
  if (String(req.body?.confirmName || "").trim() !== organization.name) {
    return res.status(400).json({ success: false, message: "Type the organization name exactly to confirm deletion." });
  }
  organization.status = "suspended";
  organization.deletedAt = new Date();
  await organization.save();
  await writeAudit(req, "organization.deleted", "Organization", organization._id, organization._id, {
    softDelete: true,
  });
  return respond(res, { id: String(organization._id), deletedAt: organization.deletedAt });
};

exports.impersonateOrganization = async (req, res) => {
  const organization = await Organization.findOne({ _id: req.params.id, deletedAt: null }).lean();
  if (!organization || organization.status !== "active") {
    return res.status(404).json({ success: false, message: "Active organization not found" });
  }
  const subscription = await Subscription.findOne({ organizationId: organization._id })
    .sort({ createdAt: -1 })
    .lean();
  if (
    !subscription ||
    subscription.status === "suspended" ||
    (subscription.endDate && new Date(subscription.endDate).getTime() < Date.now())
  ) {
    return res.status(403).json({ success: false, message: "The organization is not eligible for impersonation" });
  }
  const orgAdminRole = await Role.findOne({
    organizationId: organization._id,
    name: "Org Admin",
    isSystem: true,
  }).select("_id name");
  const admin = orgAdminRole
    ? await User.findOne({
      organizationId: organization._id,
      roleId: orgAdminRole._id,
      status: "active",
    }).select("name email role roleId organizationId branchId branchIds defaultBranchId schoolId")
    : null;
  if (!admin) {
    return res.status(404).json({ success: false, message: "No active Org Admin account was found" });
  }
  const activeBranches = await Branch.find({
    organizationId: organization._id,
    status: "active",
  }).sort({ isMain: -1, createdAt: 1, _id: 1 }).lean();
  if (!activeBranches.length) {
    return res.status(409).json({
      success: false,
      message: "This organization has no active branch. Activate or create a branch before impersonating its Org Admin.",
    });
  }
  const eligibleAdminBranchIds = new Set(activeBranches.map((branch) => String(branch._id)));
  const adminBranchId = [
    admin.defaultBranchId,
    admin.branchId,
    admin.schoolId,
  ].find((id) => id && eligibleAdminBranchIds.has(String(id)));
  const branch = activeBranches.find((item) => String(item._id) === String(adminBranchId)) || activeBranches[0];
  const token = jwt.sign(
    {
      id: admin._id,
      userType: "tenant",
      organizationId: String(organization._id),
      branchId: String(branch._id),
      impersonatedBy: {
        id: req.user.id,
        email: req.user.email,
        organizationId: String(organization._id),
      },
    },
    process.env.JWT_SECRET,
    { expiresIn: "15m" },
  );
  await writeAudit(
    req,
    "organization.impersonation_started",
    "Organization",
    organization._id,
    organization._id,
    { tenantUserId: String(admin._id), expiresInMinutes: 15 },
  );
  return respond(res, {
    token,
    user: {
      id: String(admin._id),
      name: admin.name,
      email: admin.email,
      role: admin.role,
      roleId: String(orgAdminRole._id),
      roleName: orgAdminRole.name,
      userType: "tenant",
      organizationId: String(organization._id),
      branchId: String(branch._id),
      branchIds: activeBranches.map((item) => String(item._id)),
      branches: activeBranches,
      defaultBranchId: String(branch._id),
      mustChangePassword: false,
      impersonatedBy: { name: req.user.name, email: req.user.email },
    },
  });
};

exports.listBranches = async (req, res) => {
  const filter = req.query.organizationId ? { organizationId: req.query.organizationId } : {};
  const branches = await Branch.find(filter).populate("organizationId", "name slug").sort({ createdAt: -1 }).lean();
  const data = await Promise.all(branches.map(async (branch) => {
    const [studentCount, admin] = await Promise.all([
      Student.collection.countDocuments({ $or: [{ branchId: branch._id }, { schoolId: branch._id }] }),
      User.findOne({
        organizationId: branch.organizationId?._id || branch.organizationId,
        status: "active",
        $or: [{ branchIds: branch._id }, { branchId: branch._id }, { schoolId: branch._id }],
      }).select("name email roleId").populate("roleId", "name").lean(),
    ]);
    return {
      ...branch,
      studentCount,
      admin: admin ? { name: admin.name, email: admin.email, role: admin.roleId?.name || "User" } : null,
    };
  }));
  return respond(res, data);
};

exports.createBranch = async (req, res) => {
  const { organizationId, name } = req.body;
  const fieldError = [
    validateEntityName(name, "Branch name"),
    validateEmail(req.body.email || "", "Branch email", true),
    validatePhone(req.body.phone || "", "Branch phone", true),
  ].find(Boolean);
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  const organization = await Organization.findById(organizationId);
  if (!organization || organization.status !== "active") {
    return res.status(404).json({ success: false, message: "Active organization not found" });
  }
  const { plan, subscription } = await getPlanForOrganization(organizationId);
  const branchCount = await Branch.countDocuments({ organizationId, status: "active" });
  const branchLimit = Number(plan?.limits?.branches || 0) + (Number(subscription?.extraBranches) || 0);
  if (!plan || (!plan.isUnlimited && branchCount >= branchLimit)) {
    return res.status(400).json({
      success: false,
      code: "PLAN_LIMIT_REACHED",
      message: `Branch limit reached (${branchCount} of ${plan?.isUnlimited ? "Unlimited" : branchLimit}). Increase the subscription branch limit to add another branch.`,
    });
  }
  const slug = normalizeSlug(req.body.slug || name);
  const branch = await Branch.create({ ...req.body, organizationId, name, slug });
  await writeAudit(req, "branch.created", "Branch", branch._id, organizationId);
  return respond(res, branch, 201);
};

exports.updateBranch = async (req, res) => {
  const branch = await Branch.findById(req.params.id);
  if (!branch) return res.status(404).json({ success: false, message: "Branch not found" });
  const fieldError = [
    req.body.name !== undefined ? validateEntityName(req.body.name, "Branch name") : null,
    req.body.email !== undefined ? validateEmail(req.body.email, "Branch email", true) : null,
    req.body.phone !== undefined ? validatePhone(req.body.phone, "Branch phone", true) : null,
  ].find(Boolean);
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  if (
    req.body.status &&
    req.body.status !== "active" &&
    branch.status === "active" &&
    await Branch.countDocuments({ organizationId: branch.organizationId, status: "active" }) <= 1
  ) {
    return res.status(409).json({
      success: false,
      message: "The organization must have at least one active branch.",
    });
  }
  if (req.body.slug !== undefined) {
    const slug = normalizeSlug(req.body.slug);
    if (!slug) return res.status(400).json({ success: false, message: "Enter a valid branch code." });
    if (await Branch.exists({ organizationId: branch.organizationId, slug, _id: { $ne: branch._id } })) {
      return res.status(409).json({ success: false, message: "A branch already uses this code." });
    }
    branch.slug = slug;
  }
  for (const field of ["name", "address", "phone", "email", "status"]) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) branch[field] = req.body[field];
  }
  await branch.save();
  await writeAudit(
    req,
    req.body.status ? `branch.${req.body.status}` : "branch.updated",
    "Branch",
    branch._id,
    branch.organizationId,
  );
  return respond(res, branch);
};

exports.deleteBranch = async (req, res) => {
  const branch = await Branch.findById(req.params.id);
  if (!branch) return res.status(404).json({ success: false, message: "Branch not found" });
  const activeBranchCount = await Branch.countDocuments({
    organizationId: branch.organizationId,
    status: "active",
  });
  if (branch.status === "active" && activeBranchCount <= 1) {
    return res.status(409).json({
      success: false,
      message: "The organization must have at least one active branch.",
    });
  }
  const records = await countBranchData(branch._id);
  if (Object.keys(records).length) {
    const summary = Object.entries(records).map(([name, count]) => `${name}: ${count}`).join(", ");
    return res.status(409).json({
      success: false,
      code: "BRANCH_HAS_DATA",
      message: `This branch cannot be deleted while it has school data (${summary}).`,
      data: records,
    });
  }
  const branchId = String(branch._id);
  const organizationId = branch.organizationId;
  await branch.deleteOne();
  await writeAudit(req, "branch.deleted", "Branch", branchId, organizationId);
  return respond(res, { id: branchId });
};

exports.listPlans = async (req, res) => {
  const filter = req.query.availableForNewOrganizations === "true"
    ? {
        isActive: true,
        isSystem: { $ne: true },
        name: { $not: /^Legacy Unlimited/i },
      }
    : {};
  return respond(res, await Plan.find(filter).sort({ createdAt: -1 }).lean());
};

exports.createPlan = async (req, res) => {
  const nameError = validateEntityName(req.body.name, "Plan name");
  if (nameError) return res.status(400).json({ success: false, message: nameError });
  const knownModules = new Set(await ModuleCatalog.distinct("key"));
  if (
    !Array.isArray(req.body.includedModules) ||
    req.body.includedModules.some((module) => !knownModules.has(module))
  ) {
    return res.status(400).json({ success: false, message: "Choose only modules in the platform catalog" });
  }
  const plan = await Plan.create({ ...req.body, isSystem: false });
  await writeAudit(req, "plan.created", "Plan", plan._id);
  return respond(res, plan, 201);
};

exports.syncModules = async (req, res) => {
  if (req.user?.role !== "super_admin") {
    return res.status(403).json({ success: false, message: "Only a Super Admin can sync the module catalog." });
  }
  const { seedModuleCatalog } = require("../seeds/platformSeed");
  const summary = await seedModuleCatalog();
  await writeAudit(req, "module.catalog_synced", "ModuleCatalog", "catalog", null, summary);
  console.info("Module catalog sync:", JSON.stringify(summary));
  const modules = await ModuleCatalog.find({}).sort({ sortOrder: 1 }).lean();
  return respond(res, { summary, modules });
};

exports.updatePlan = async (req, res) => {
  const allowedFields = ["name", "description", "price", "currency", "billingCycle", "trialDays", "limits", "quotas", "includedModules", "isUnlimited", "isActive"];
  const updates = Object.fromEntries(
    allowedFields
      .filter((field) => Object.prototype.hasOwnProperty.call(req.body, field))
      .map((field) => [field, req.body[field]]),
  );
  if (updates.name !== undefined) {
    const nameError = validateEntityName(updates.name, "Plan name");
    if (nameError) return res.status(400).json({ success: false, message: nameError });
  }
  if (updates.includedModules) {
    const knownModules = new Set(await ModuleCatalog.distinct("key"));
    if (!Array.isArray(updates.includedModules) || updates.includedModules.some((module) => !knownModules.has(module))) {
      return res.status(400).json({ success: false, message: "Choose only modules in the platform catalog" });
    }
  }
  const plan = await Plan.findByIdAndUpdate(req.params.id, updates, {
    new: true,
    runValidators: true,
  });
  if (!plan) return res.status(404).json({ success: false, message: "Plan not found" });
  await ensurePlanCommunicationDefaults(plan);
  await writeAudit(req, "plan.updated", "Plan", plan._id);
  return respond(res, plan);
};

exports.deletePlan = async (req, res) => {
  const plan = await Plan.findById(req.params.id);
  if (!plan) return res.status(404).json({ success: false, message: "Plan not found" });
  const inUse = await Subscription.exists({ planId: plan._id });
  if (inUse) {
    return res.status(409).json({
      success: false,
      code: "PLAN_IN_USE",
      message: "Plan is in use, deactivate it instead.",
    });
  }
  await plan.deleteOne();
  await writeAudit(req, "plan.deleted", "Plan", plan._id);
  return respond(res, { id: String(plan._id) });
};

exports.listSubscriptions = async (_req, res) => {
  const subscriptions = await Subscription.find({})
    .populate("organizationId", "name slug")
    .populate("planId", "name price billingCycle limits includedModules isUnlimited")
    .sort({ createdAt: -1 })
    .lean();
  const requests = subscriptions.length
    ? await PlanChangeRequest.find({
        subscriptionId: { $in: subscriptions.map((subscription) => subscription._id) },
        status: "pending",
      })
        .populate("requestedPlanId", "name price billingCycle limits includedModules isUnlimited")
        .sort({ createdAt: -1 })
        .lean()
    : [];
  const requestBySubscription = new Map(
    requests.map((request) => [String(request.subscriptionId), request]),
  );
  return respond(res, subscriptions.map((subscription) => {
    const extraBranches = Number(subscription.extraBranches) || 0;
    const effectiveBranchLimit = subscription.planId?.isUnlimited
      ? null
      : (Number(subscription.planId?.limits?.branches) || 0) + extraBranches;
    return {
      ...subscription,
      extraBranches,
      limits: {
        ...(subscription.planId?.limits || {}),
        branches: effectiveBranchLimit,
      },
      status: subscriptionStatusForDisplay(subscription),
      planChangeRequest: requestBySubscription.get(String(subscription._id)) || null,
    };
  }));
};

exports.countPendingPlanChangeRequests = async (_req, res) => {
  const count = await PlanChangeRequest.countDocuments({ status: "pending" });
  return respond(res, { count });
};

exports.updateSubscription = async (req, res) => {
  const subscription = await Subscription.findById(req.params.id);
  if (!subscription) return res.status(404).json({ success: false, message: "Subscription not found" });
  const { action } = req.body || {};
  if (action) {
    let auditAction;
    let changedPlan = null;
    if (action === "change_plan") {
      if (!req.body.planId || !mongoose.Types.ObjectId.isValid(req.body.planId)) {
        return res.status(400).json({ success: false, message: "Choose a valid plan." });
      }
      const plan = await Plan.findOne({ _id: req.body.planId, isActive: true });
      if (!plan || plan.isSystem || /^Legacy Unlimited/i.test(plan.name)) {
        return res.status(400).json({ success: false, message: "Choose an active, non-system plan." });
      }
      subscription.planId = plan._id;
      changedPlan = plan;
      auditAction = "subscription.plan_changed";
    } else if (action === "extend_trial") {
      const days = Number(req.body.days);
      if (subscription.status !== "trial" || !Number.isInteger(days) || days < 1 || days > 365) {
        return res.status(400).json({ success: false, message: "Trial extensions require an active trial and 1–365 days." });
      }
      const base = subscription.trialEndsAt || subscription.endDate || new Date();
      const extension = new Date(base);
      extension.setDate(extension.getDate() + days);
      subscription.trialEndsAt = extension;
      subscription.endDate = extension;
      auditAction = "subscription.trial_extended";
    } else if (action === "renew") {
      const plan = subscription.planId
        ? await Plan.findById(subscription.planId).lean()
        : null;
      if (!plan) return res.status(409).json({ success: false, message: "Assign a plan before renewing this subscription." });
      const now = new Date();
      const start = subscription.endDate && subscription.endDate > now
        ? new Date(subscription.endDate)
        : now;
      const end = new Date(start);
      if (plan.billingCycle === "yearly") end.setFullYear(end.getFullYear() + 1);
      else end.setMonth(end.getMonth() + 1);
      subscription.status = "active";
      subscription.startDate = subscription.startDate || now;
      subscription.endDate = end;
      subscription.renewsAt = end;
      subscription.cancelAtPeriodEnd = false;
      auditAction = "subscription.renewed";
    } else if (action === "suspend") {
      subscription.status = "suspended";
      auditAction = "subscription.suspended";
    } else if (action === "cancel") {
      subscription.status = "cancelled";
      subscription.cancelAtPeriodEnd = false;
      auditAction = "subscription.cancelled";
    } else if (action === "set_extra_branches") {
      const extraBranches = Number(req.body.extraBranches);
      if (!Number.isInteger(extraBranches) || extraBranches < 0 || extraBranches > 10000) {
        return res.status(400).json({
          success: false,
          message: "Extra branches must be a whole number from 0 to 10,000.",
        });
      }
      const previousExtraBranches = Number(subscription.extraBranches) || 0;
      subscription.extraBranches = extraBranches;
      auditAction = "subscription.extra_branches_updated";
      await subscription.save();
      await writeAudit(
        req,
        auditAction,
        "Subscription",
        subscription._id,
        subscription.organizationId,
        {
          previousExtraBranches,
          extraBranches,
        },
      );
      return respond(res, subscription);
    } else {
      return res.status(400).json({ success: false, message: "Choose a supported subscription action." });
    }
    await subscription.save();
    if (changedPlan?.includedModules?.includes("communication")) {
      await ensureCommunicationDefaultsForOrganization(subscription.organizationId);
    }
    await writeAudit(req, auditAction, "Subscription", subscription._id, subscription.organizationId, {
      action,
      planId: subscription.planId ? String(subscription.planId) : null,
    });
    return respond(res, subscription);
  }

  const allowedFields = ["planId", "status", "startDate", "endDate", "trialEndsAt", "renewsAt", "cancelAtPeriodEnd", "notes"];
  const updates = Object.fromEntries(
    allowedFields
      .filter((field) => Object.prototype.hasOwnProperty.call(req.body, field))
      .map((field) => [field, req.body[field]]),
  );
  if (updates.planId !== undefined) {
    if (!mongoose.Types.ObjectId.isValid(updates.planId)) {
      return res.status(400).json({ success: false, message: "Choose a valid plan." });
    }
    const selectedPlan = await Plan.findOne({
      _id: updates.planId,
      isActive: true,
      isSystem: { $ne: true },
      name: { $not: /^Legacy Unlimited/i },
    });
    if (!selectedPlan) {
      return res.status(400).json({ success: false, message: "Choose an active, non-system plan." });
    }
  }
  let assignedPlan = null;
  if (updates.planId !== undefined) assignedPlan = await Plan.findById(updates.planId).lean();
  Object.assign(subscription, updates);
  await subscription.save();
  if (assignedPlan?.includedModules?.includes("communication")) {
    await ensureCommunicationDefaultsForOrganization(subscription.organizationId);
  }
  await writeAudit(req, "subscription.updated", "Subscription", subscription._id, subscription.organizationId);
  return respond(res, subscription);
};

exports.listInvoices = async (_req, res) =>
  respond(res, (await PlatformInvoice.find({}).populate("organizationId", "name").sort({ createdAt: -1 }).lean()).map((invoice) => ({
    ...invoice,
    status: invoice.status === "pending" && new Date(invoice.dueDate) < new Date()
      ? "overdue"
      : invoice.status,
  })));

exports.getInvoiceSettings = async (_req, res) => {
  const settings = await PlatformSystemSettings.findOne({ key: "platform" })
    .select("gstPercent")
    .lean();
  return respond(res, { gstPercent: settings?.gstPercent ?? 18 });
};

exports.exportInvoice = async (req, res) => {
  const invoice = await PlatformInvoice.findById(req.params.id)
    .populate("organizationId", "name")
    .lean();
  if (!invoice) return res.status(404).json({ success: false, message: "Invoice not found" });
  await writeAudit(req, "invoice.exported", "PlatformInvoice", invoice._id, invoice.organizationId?._id || invoice.organizationId);
  return respond(res, {
    ...invoice,
    status: invoice.status === "pending" && new Date(invoice.dueDate) < new Date()
      ? "overdue"
      : invoice.status,
  });
};

exports.createInvoice = async (req, res) => {
  const { organizationId, items = [], dueDate } = req.body;
  if (!mongoose.Types.ObjectId.isValid(organizationId)) {
    return res.status(400).json({ success: false, message: "Select a valid organization." });
  }
  const organization = await Organization.findOne({ _id: organizationId, deletedAt: null });
  if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
  if (!Array.isArray(items) || !items.length || items.length > 100 || !dueDate) {
    return res.status(400).json({ success: false, message: "Provide 1–100 invoice items and a due date." });
  }
  const normalizedItems = [];
  for (const item of items) {
    const description = String(item?.description || "").trim();
    const quantity = Number(item?.quantity ?? 1);
    const unitPrice = Number(item?.unitPrice);
    if (!description || description.length > 200 || !Number.isInteger(quantity) || quantity < 1 ||
        item?.unitPrice === undefined || item?.unitPrice === null || item?.unitPrice === "" ||
        !Number.isFinite(unitPrice) || unitPrice < 0) {
      return res.status(400).json({ success: false, message: "Each item needs a description, positive whole-number quantity, and non-negative unit price." });
    }
    normalizedItems.push({
      description,
      quantity,
      unitPrice,
      amount: quantity * unitPrice,
    });
  }
  const parseDate = (value, endOfDay = false) => /^\d{4}-\d{2}-\d{2}$/.test(String(value))
    ? new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`)
    : new Date(value);
  const parsedDueDate = parseDate(dueDate, true);
  const issuedAt = req.body.issuedAt ? parseDate(req.body.issuedAt) : new Date();
  if (Number.isNaN(parsedDueDate.getTime()) || Number.isNaN(issuedAt.getTime())) {
    return res.status(400).json({ success: false, message: "Enter valid issue and due dates." });
  }
  const settings = await PlatformSystemSettings.findOne({ key: "platform" }).lean();
  const subtotal = normalizedItems.reduce((total, item) => total + item.amount, 0);
  if (!Number.isFinite(subtotal)) {
    return res.status(400).json({ success: false, message: "Invoice subtotal is outside the supported range." });
  }
  const gstPercent = Number(req.body.gstPercent ?? settings?.gstPercent ?? 0);
  if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100) {
    return res.status(400).json({ success: false, message: "GST percentage must be between 0 and 100." });
  }
  const gstAmount = subtotal * gstPercent / 100;
  if (!Number.isFinite(gstAmount) || !Number.isFinite(subtotal + gstAmount)) {
    return res.status(400).json({ success: false, message: "Invoice total is outside the supported range." });
  }
  let subscriptionId = req.body.subscriptionId;
  let linkedSubscription;
  if (subscriptionId) {
    linkedSubscription = await Subscription.findOne({ _id: subscriptionId, organizationId });
    if (!linkedSubscription) return res.status(400).json({ success: false, message: "The selected subscription does not belong to this organization." });
  } else {
    linkedSubscription = await Subscription.findOne({ organizationId }).sort({ createdAt: -1 }).select("_id planId").lean();
    subscriptionId = linkedSubscription?._id;
  }
  const plan = linkedSubscription?.planId
    ? await Plan.findById(linkedSubscription.planId).select("currency").lean()
    : null;
  const invoice = await PlatformInvoice.create({
    organizationId,
    subscriptionId,
    currency: plan?.currency || "INR",
    billingName: req.body.billingName || organization.contactName || organization.name,
    billingEmail: req.body.billingEmail || organization.contactEmail || "",
    billingPhone: req.body.billingPhone || organization.contactPhone || "",
    billingAddress: req.body.billingAddress || "",
    invoiceNumber: `${settings?.invoicePrefix || "SCH"}-${Date.now()}`,
    items: normalizedItems,
    subtotal,
    gstPercent,
    gstAmount,
    total: subtotal + gstAmount,
    status: parsedDueDate < new Date() ? "overdue" : "pending",
    issuedAt,
    dueDate: parsedDueDate,
  });
  await writeAudit(req, "invoice.created", "PlatformInvoice", invoice._id, organizationId);
  const orgAdminRoleIds = await Role.find({
    organizationId,
    name: "Org Admin",
  }).distinct("_id");
  const orgAdmins = await User.find({
    organizationId,
    status: "active",
    $or: [{ role: "admin" }, { roleId: { $in: orgAdminRoleIds } }],
  }).select("_id");
  await createUserNotifications({
    recipientIds: orgAdmins.map((user) => String(user._id)),
    category: "fees",
    title: `New platform invoice ${invoice.invoiceNumber}`,
    message: `${invoice.currency} ${invoice.total.toFixed(2)} is due ${invoice.dueDate.toLocaleDateString()}.`,
    link: "/my-subscription",
    organizationId,
    io: req.app.get("io"),
  });
  const delivery = await sendInvoiceNotice(invoice, organization);
  return respond(res, { ...invoice.toObject(), delivery }, 201);
};

exports.markInvoicePaid = async (req, res) => {
  const invoice = await PlatformInvoice.findById(req.params.id);
  if (!invoice) return res.status(404).json({ success: false, message: "Invoice not found" });
  if (invoice.status === "paid") {
    return res.status(409).json({ success: false, message: "This invoice has already been paid." });
  }
  if (invoice.status === "void") {
    return res.status(409).json({ success: false, message: "A void invoice cannot be paid." });
  }
  const amount = Number(req.body.amount);
  const paymentMethod = String(req.body.paymentMethod || "").trim();
  const paymentReference = String(req.body.paymentReference || "").trim();
  const paidAt = req.body.paidAt ? new Date(req.body.paidAt) : new Date();
  if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount - invoice.total) > 0.01) {
    return res.status(400).json({ success: false, message: "Payment amount must match the invoice total." });
  }
  if (!paymentMethod || paymentMethod.length > 80 || paymentReference.length > 160 || Number.isNaN(paidAt.getTime())) {
    return res.status(400).json({ success: false, message: "Payment mode and a valid payment date are required." });
  }
  invoice.status = "paid";
  Object.assign(invoice, await manualPaymentAdapter.recordPayment({
    amount,
    paymentMethod,
    paymentReference,
    paidAt,
  }));
  await invoice.save();
  await writeAudit(req, "invoice.paid", "PlatformInvoice", invoice._id, invoice.organizationId, {
    paymentReference: invoice.paymentReference,
  });
  const organization = await Organization.findById(invoice.organizationId);
  const delivery = organization
    ? await sendInvoiceNotice(invoice, organization, true)
    : { email: { sent: false, error: "Invoice organization was not found." } };
  return respond(res, { ...invoice.toObject(), delivery });
};

exports.reviewPlanChangeRequest = async (req, res) => {
  const { requestId, action } = req.body || {};
  const reason = req.body?.reason ?? req.body?.decisionNote ?? "";
  if (!mongoose.Types.ObjectId.isValid(requestId) || !["approve", "reject"].includes(action)) {
    return res.status(400).json({ success: false, message: "Choose a plan-change request and approve or reject it." });
  }
  const request = await PlanChangeRequest.findOne({
    _id: requestId,
    subscriptionId: req.params.id,
    status: "pending",
  });
  if (!request) return res.status(404).json({ success: false, message: "Pending plan-change request not found." });
  const subscription = await Subscription.findById(req.params.id);
  if (!subscription) return res.status(404).json({ success: false, message: "Subscription not found." });
  if (String(subscription.organizationId) !== String(request.organizationId)) {
    return res.status(409).json({ success: false, message: "This request does not belong to the subscription's organization." });
  }
  if (typeof reason !== "string" || reason.length > 2000) {
    return res.status(400).json({ success: false, message: "The decision reason cannot exceed 2,000 characters." });
  }
  if (action === "reject" && !reason.trim()) {
    return res.status(400).json({ success: false, message: "A reason is required to reject a plan-change request." });
  }
  if (action === "approve") {
    const plan = await Plan.findOne({
      _id: request.requestedPlanId,
      isActive: true,
      isSystem: { $ne: true },
      name: { $not: /^Legacy Unlimited/i },
    });
    if (!plan) return res.status(409).json({ success: false, message: "The requested plan is no longer available." });
    subscription.planId = plan._id;
    if (plan.includedModules?.includes("communication")) {
      await ensureCommunicationDefaultsForOrganization(subscription.organizationId);
    }
    await ensurePlanCommunicationDefaults(plan);
    await subscription.save();
    request.status = "approved";
  } else {
    request.status = "rejected";
  }
  request.decidedBy = req.user.id;
  request.decidedAt = new Date();
  request.reason = reason.trim().slice(0, 2000);
  request.reviewedBy = req.user.id;
  request.reviewedAt = request.decidedAt;
  request.decisionNote = request.reason;
  await request.save();
  let requestedBy = await withTenantContext(
    { organizationId: request.organizationId, branchId: null, organizationWide: true },
    () => User.findById(request.requestedBy).select("branchId email name"),
  );
  const delivery = {
    email: { sent: false, error: "The requester has no email address." },
    notification: { created: false },
  };
  if (request.ticketId) {
    const ticket = await SupportTicket.findById(request.ticketId);
    if (ticket) {
      ticket.status = "resolved";
      ticket.messages.push({
        authorId: req.user.id,
        authorName: req.user.name,
        authorType: "platform",
        body: `Plan change ${request.status}.${request.reason ? ` ${request.reason}` : ""}`,
      });
      await ticket.save();
      await createUserNotifications({
        recipientIds: [ticket.createdBy],
        category: "support",
        title: "Support ticket status changed",
        message: `${ticket.subject} is now resolved.`,
        link: "/support",
        organizationId: ticket.organizationId,
        branchId: ticket.branchId,
        io: req.app.get("io"),
      });
    }
  }
  const planNotifications = await createUserNotifications({
    recipientIds: [request.requestedBy],
    category: "plan_request",
    title: `Plan change ${request.status}`,
    message: `Your request to change plans was ${request.status}.${request.reason ? ` ${request.reason}` : ""}`,
    link: "/my-subscription",
    organizationId: request.organizationId,
    branchId: requestedBy?.branchId || null,
    io: req.app.get("io"),
  });
  delivery.notification = { created: planNotifications.length > 0 };
  if (requestedBy?.email) {
    try {
      await sendEmail({
        to: requestedBy.email,
        subject: `Plan change request ${request.status}`,
        html: `<p>Hello ${escapeHtml(requestedBy.name || "there")},</p><p>Your plan change request was ${escapeHtml(request.status)}.</p>${request.reason ? `<p>${escapeHtml(request.reason)}</p>` : ""}`,
      });
      delivery.email = { sent: true };
    } catch (error) {
      delivery.email = { sent: false, error: error.message };
    }
  }
  await writeAudit(
    req,
    `subscription.plan_change_${request.status}`,
    "PlanChangeRequest",
    request._id,
    request.organizationId,
    {
      subscriptionId: String(subscription._id),
      requestedPlanId: String(request.requestedPlanId),
      reason: request.reason,
    },
  );
  return respond(res, { request, subscription, delivery });
};

exports.updateInvoice = async (req, res) => {
  const invoice = await PlatformInvoice.findById(req.params.id);
  if (!invoice) return res.status(404).json({ success: false, message: "Invoice not found" });
  if (invoice.status !== "pending" || new Date(invoice.dueDate) < new Date()) {
    return res.status(409).json({ success: false, message: "Only pending invoices can be edited." });
  }
  if (req.body.items !== undefined) {
    if (!Array.isArray(req.body.items) || !req.body.items.length || req.body.items.length > 100) {
      return res.status(400).json({ success: false, message: "Provide between 1 and 100 invoice items." });
    }
    const items = [];
    for (const item of req.body.items) {
      const description = String(item?.description || "").trim();
      const quantity = Number(item?.quantity ?? 1);
      const unitPrice = Number(item?.unitPrice);
      if (!description || !Number.isInteger(quantity) || quantity < 1 || !Number.isFinite(unitPrice) || unitPrice < 0) {
        return res.status(400).json({ success: false, message: "Each item needs a description, positive quantity, and non-negative unit price." });
      }
      items.push({ description, quantity, unitPrice, amount: quantity * unitPrice });
    }
    invoice.items = items;
  }
  if (req.body.dueDate !== undefined) {
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.dueDate))
      ? new Date(`${req.body.dueDate}T23:59:59.999Z`)
      : new Date(req.body.dueDate);
    if (Number.isNaN(dueDate.getTime())) {
      return res.status(400).json({ success: false, message: "Enter a valid invoice due date." });
    }
    invoice.dueDate = dueDate;
  }
  if (req.body.gstPercent !== undefined) {
    const gstPercent = Number(req.body.gstPercent);
    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100) {
      return res.status(400).json({ success: false, message: "GST percentage must be between 0 and 100." });
    }
    invoice.gstPercent = gstPercent;
  }
  invoice.subtotal = invoice.items.reduce((total, item) => total + item.amount, 0);
  invoice.gstAmount = invoice.subtotal * invoice.gstPercent / 100;
  invoice.total = invoice.subtotal + invoice.gstAmount;
  await invoice.save();
  await writeAudit(req, "invoice.updated", "PlatformInvoice", invoice._id, invoice.organizationId);
  return respond(res, invoice);
};

exports.voidInvoice = async (req, res) => {
  const invoice = await PlatformInvoice.findById(req.params.id);
  if (!invoice) return res.status(404).json({ success: false, message: "Invoice not found" });
  if (invoice.status === "paid") {
    return res.status(409).json({ success: false, message: "Paid invoices cannot be voided or deleted." });
  }
  if (invoice.status === "void") {
    return res.status(409).json({ success: false, message: "This invoice is already void." });
  }
  invoice.status = "void";
  await invoice.save();
  await writeAudit(req, "invoice.voided", "PlatformInvoice", invoice._id, invoice.organizationId);
  return respond(res, invoice);
};

exports.listPlatformUsers = async (_req, res) =>
  respond(res, await PlatformUser.find({}).select("-password").sort({ createdAt: -1 }).lean());

exports.createPlatformUser = async (req, res) => {
  const { name, email, password, role } = req.body || {};
  const fieldError = validateName(name) || validateEmail(email);
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return res.status(400).json({ success: false, message: "Password must be between 8 and 128 characters." });
  }
  if (!PLATFORM_ROLE_DEFINITIONS.some((definition) => definition.role === role)) {
    return res.status(400).json({ success: false, message: "Platform role must be Super Admin, Support, or Billing." });
  }
  const user = await PlatformUser.create({
    name: name.trim(),
    email: email.trim().toLowerCase(),
    password,
    role,
    permissions: req.body.permissions || [],
  });
  await writeAudit(req, "platform_user.created", "PlatformUser", user._id);
  return respond(res, await PlatformUser.findById(user._id).select("-password"), 201);
};

exports.updatePlatformUser = async (req, res) => {
  const user = await PlatformUser.findById(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: "Platform user not found" });
  const fieldError = [
    req.body.name !== undefined ? validateName(req.body.name) : null,
    req.body.email !== undefined ? validateEmail(req.body.email) : null,
  ].find(Boolean);
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  const nextRole = req.body.role ?? user.role;
  const nextStatus = req.body.status ?? user.status;
  if (String(req.user.id) === String(user._id) && nextStatus === "inactive") {
    return res.status(409).json({ success: false, message: "You cannot deactivate your own platform account." });
  }
  if (
    user.role === "super_admin" &&
    user.status === "active" &&
    (nextRole !== "super_admin" || nextStatus !== "active")
  ) {
    const activeSuperAdmins = await PlatformUser.countDocuments({
      role: "super_admin",
      status: "active",
    });
    if (activeSuperAdmins <= 1) {
      return res.status(409).json({
        success: false,
        message: "The last active Super Admin cannot be demoted or deactivated",
      });
    }
  }
  const previousRole = user.role;
  for (const field of ["role", "status"]) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) user[field] = req.body[field];
  }
  if (req.body.name !== undefined) user.name = req.body.name.trim();
  if (req.body.email !== undefined) {
    const email = req.body.email.trim().toLowerCase();
    const duplicate = await PlatformUser.exists({ email, _id: { $ne: user._id } });
    if (duplicate) return res.status(409).json({ success: false, message: "An account already uses this email address." });
    user.email = email;
  }
  await user.save();
  if (previousRole !== user.role) {
    await writeAudit(req, "platform_user.role_changed", "PlatformUser", user._id, null, {
      previousRole,
      role: user.role,
    });
  }
  await writeAudit(req, "platform_user.updated", "PlatformUser", user._id);
  return respond(res, await PlatformUser.findById(user._id).select("-password"));
};

exports.resetPlatformUserPassword = async (req, res) => {
  const user = await PlatformUser.findById(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: "Platform user not found" });
  const temporaryPassword = `${crypto.randomBytes(12).toString("hex")}aA!`;
  user.password = temporaryPassword;
  user.mustChangePassword = true;
  await user.save();
  await writeAudit(req, "platform_user.password_reset", "PlatformUser", user._id);
  return respond(res, {
    id: String(user._id),
    name: user.name,
    email: user.email,
    temporaryPassword,
  });
};

exports.listPlatformRoles = async (_req, res) => {
  const storedRoles = await PlatformRole.find({}).lean();
  const data = PLATFORM_ROLE_DEFINITIONS.map((definition) => {
    const stored = storedRoles.find((item) => item.role === definition.role);
    return {
      role: definition.role,
      name: definition.name,
      description: definition.description,
      permissions: definition.role === "super_admin"
        ? ["*"]
        : stored?.permissions || definition.permissions,
      isSystem: true,
    };
  });
  return respond(res, {
    actions: PLATFORM_ACTIONS,
    menuItems: PLATFORM_MENU_ITEMS,
    roles: data,
  });
};

exports.syncPlatformRoles = async (req, res) => {
  const { seedPlatformRoles } = require("../seeds/platformSeed");
  const summary = await seedPlatformRoles();
  await writeAudit(req, "platform_roles.synced", "PlatformRole", "catalog", null, summary);
  return respond(res, { summary, roles: await PlatformRole.find({}).sort({ role: 1 }).lean() });
};

exports.updatePlatformRole = async (req, res) => {
  const definition = PLATFORM_ROLE_DEFINITIONS.find(
    (item) => item.role === req.params.role,
  );
  if (!definition) {
    return res.status(404).json({ success: false, message: "Platform role not found" });
  }
  if (definition.role === "super_admin") {
    return res.status(409).json({
      success: false,
      message: "Super Admin always has full platform access and cannot be changed.",
    });
  }
  const { permissions } = req.body || {};
  if (
    !Array.isArray(permissions) ||
    permissions.some(
      (permission) =>
        typeof permission !== "string" ||
        !PLATFORM_PERMISSION_KEYS.has(permission) ||
        permission === "*",
    )
  ) {
    return res.status(400).json({
      success: false,
      message: "Permissions must contain valid platform menu actions.",
    });
  }

  const previous = await PlatformRole.findOne({ role: definition.role }).lean();
  const previousPermissions = previous?.permissions || definition.permissions;
  const normalizedPermissions = [...new Set(permissions)].sort();
  const platformRole = await PlatformRole.findOneAndUpdate(
    { role: definition.role },
    {
      $set: {
        role: definition.role,
        name: definition.name,
        description: definition.description,
        permissions: normalizedPermissions,
        isSystem: true,
      },
    },
    { upsert: true, returnDocument: "after", runValidators: true },
  );
  await writeAudit(
    req,
    "platform_role.permissions_changed",
    "PlatformRole",
    platformRole._id,
    null,
    { role: definition.role, previousPermissions, permissions: normalizedPermissions },
  );
  return respond(res, {
    role: platformRole.role,
    name: platformRole.name,
    description: platformRole.description,
    permissions: platformRole.permissions,
    isSystem: platformRole.isSystem,
  });
};

exports.listTickets = async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  return respond(res, await SupportTicket.find(filter)
    .populate("organizationId", "name")
    .populate("assignedTo", "name email")
    .sort({ updatedAt: -1 })
    .lean());
};

exports.getTicket = async (req, res) => {
  const [ticket, assignees] = await Promise.all([
    SupportTicket.findById(req.params.id)
      .populate("organizationId", "name slug")
      .populate("assignedTo", "name email")
      .lean(),
    PlatformUser.find({ status: "active" }).select("name email role").sort({ name: 1 }).lean(),
  ]);
  if (!ticket) return res.status(404).json({ success: false, message: "Support ticket not found" });
  return respond(res, { ...ticket, assignees });
};

exports.updateTicket = async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) return res.status(404).json({ success: false, message: "Support ticket not found" });
  const updates = {};
  if (req.body.status !== undefined) {
    if (!["open", "in_progress", "resolved", "closed"].includes(req.body.status)) {
      return res.status(400).json({ success: false, message: "Choose a valid ticket status." });
    }
    updates.status = req.body.status;
  }
  if (req.body.priority !== undefined) {
    if (!["low", "normal", "high", "urgent"].includes(req.body.priority)) {
      return res.status(400).json({ success: false, message: "Choose a valid ticket priority." });
    }
    updates.priority = req.body.priority;
  }
  if (req.body.assignedTo !== undefined) {
    if (req.body.assignedTo === null || req.body.assignedTo === "") {
      updates.assignedTo = null;
    } else {
      const assignee = await PlatformUser.findOne({
        _id: req.body.assignedTo,
        status: "active",
      }).select("_id");
      if (!assignee) return res.status(400).json({ success: false, message: "Choose an active platform user." });
      updates.assignedTo = assignee._id;
    }
  }
  if (!Object.keys(updates).length) {
    return res.status(400).json({ success: false, message: "Provide a ticket status, priority, or assignee to update." });
  }
  const previous = {
    status: ticket.status,
    priority: ticket.priority,
    assignedTo: ticket.assignedTo ? String(ticket.assignedTo) : null,
  };
  Object.assign(ticket, updates);
  await ticket.save();
  await writeAudit(req, "support_ticket.updated", "SupportTicket", ticket._id, ticket.organizationId, {
    previous,
    updates: {
      ...updates,
      assignedTo: updates.assignedTo ? String(updates.assignedTo) : updates.assignedTo,
    },
  });
  if (previous.status !== ticket.status) {
    await createUserNotifications({
      recipientIds: [ticket.createdBy],
      category: "support",
      title: "Support ticket status changed",
      message: `${ticket.subject} is now ${ticket.status.replace("_", " ")}.`,
      link: "/support",
      organizationId: ticket.organizationId,
      branchId: ticket.branchId,
      io: req.app.get("io"),
    });
  }
  return respond(res, ticket);
};

exports.replyToTicket = async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) return res.status(404).json({ success: false, message: "Support ticket not found" });
  if (typeof req.body.body !== "string" || !req.body.body.trim() || req.body.body.length > 10000) {
    return res.status(400).json({ success: false, message: "Reply must contain 1–10,000 characters." });
  }
  ticket.messages.push({
    authorId: req.user.id,
    authorName: req.user.name,
    authorType: "platform",
    body: req.body.body.trim(),
  });
  await ticket.save();
  await writeAudit(req, "support_ticket.replied", "SupportTicket", ticket._id, ticket.organizationId);
  await createUserNotifications({
    recipientIds: getTenantTicketRecipientIds(ticket),
    category: "support",
    title: "Support ticket reply",
    message: `${ticket.subject} received a new reply from ${req.user.name}.`,
    link: "/support",
    organizationId: ticket.organizationId,
    branchId: ticket.branchId,
    io: req.app.get("io"),
  });
  return respond(res, ticket);
};

exports.listModules = async (_req, res) =>
  respond(res, await ModuleCatalog.find({}).sort({ sortOrder: 1 }).lean());

exports.upsertModule = async (req, res) => {
  const moduleKey = req.params.key;
  const existing = await ModuleCatalog.findOne({ key: moduleKey });
  if (!MODULES.includes(moduleKey) && !existing) {
    return res.status(400).json({ success: false, message: "Unknown school module" });
  }
  const updates = Object.fromEntries(
    ["name", "description", "group", "category", "order", "status", "defaultEnabled", "comingSoon", "sortOrder"]
      .filter((field) => Object.prototype.hasOwnProperty.call(req.body, field))
      .map((field) => [field, req.body[field]]),
  );
  if (
    (existing?.comingSoon || existing?.status === "coming_soon") &&
    (updates.comingSoon === false || updates.defaultEnabled === true || updates.status !== undefined && updates.status !== "coming_soon")
  ) {
    return res.status(400).json({ success: false, message: "On-hold modules cannot be enabled before release" });
  }
  const module = await ModuleCatalog.findOneAndUpdate(
    { key: moduleKey },
    { $set: updates },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await writeAudit(req, "module.updated", "ModuleCatalog", module._id);
  return respond(res, module);
};

exports.listAuditLogs = async (req, res) => {
  const platformFilter = {};
  const schoolFilter = {};
  if (req.query.organizationId) {
    platformFilter.organizationId = req.query.organizationId;
    schoolFilter.organizationId = req.query.organizationId;
  }
  if (req.query.action) {
    platformFilter.action = req.query.action;
    schoolFilter.action = req.query.action;
  }
  const [platformEntries, schoolEntries] = await Promise.all([
    PlatformAuditLog.find(platformFilter).sort({ createdAt: -1 }).limit(500).lean(),
    AuditEntry.find(schoolFilter).sort({ createdAt: -1 }).limit(500).lean(),
  ]);
  const normalizedSchoolEntries = schoolEntries.map((entry) => ({
    _id: entry._id,
    actorId: entry.actorId,
    actorName: entry.actorName,
    actorEmail: "",
    actorRole: entry.actorRole,
    action: entry.action,
    targetType: entry.entityType,
    targetId: entry.entityId,
    organizationId: entry.organizationId,
    ip: entry.ipAddress,
    createdAt: entry.createdAt,
    scope: "school",
    details: {
      summary: entry.summary,
      module: entry.module,
      before: entry.before,
      after: entry.after,
      branchId: entry.branchId,
      userAgent: entry.userAgent,
    },
  }));
  return respond(res, [...platformEntries, ...normalizedSchoolEntries]
    .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt))
    .slice(0, 500));
};

exports.listPlatformBackups = async (req, res) => {
  const organizations = await Organization.find({ deletedAt: null }).select("_id name slug").sort({ name: 1 }).lean();
  const jobs = await DataOperationJob.find({ kind: "backup" })
    .sort({ createdAt: -1 })
    .select("organizationId branchId status fileSize checksum createdAt completedAt fileName")
    .limit(2000)
    .lean();
  const latest = new Map();
  for (const job of jobs) {
    const key = String(job.organizationId);
    if (!latest.has(key)) latest.set(key, job);
  }
  return respond(res, organizations.map((organization) => {
    const backup = latest.get(String(organization._id));
    return {
      _id: organization._id,
      organizationId: organization._id,
      organizationName: organization.name,
      slug: organization.slug,
      lastBackupAt: backup?.completedAt || backup?.createdAt || null,
      status: backup?.status || "never",
      fileSize: backup?.fileSize || 0,
      checksum: backup?.checksum || "",
      backupJobId: backup?._id || null,
    };
  }));
};

exports.triggerPlatformBackup = async (req, res) => {
  const organizationId = req.body?.organizationId;
  if (!mongoose.Types.ObjectId.isValid(organizationId)) {
    return res.status(400).json({ success: false, message: "Choose a valid organization" });
  }
  const organization = await Organization.findOne({ _id: organizationId, deletedAt: null }).select("_id").lean();
  if (!organization) return res.status(404).json({ success: false, message: "Organization was not found" });
  const job = await DataOperationJob.create({
    organizationId,
    branchId: null,
    requestedByPlatform: req.user.id,
    kind: "backup",
    format: "zip",
  });
  await writeAudit(req, "organization.backup.queued", "DataOperationJob", job._id, organizationId);
  return respond(res, job, 202);
};

exports.getSystemSettings = async (_req, res) => {
  let settings = await PlatformSystemSettings.findOne({ key: "platform" });
  if (!settings) settings = await PlatformSystemSettings.create({ key: "platform" });
  return respond(res, settings);
};

exports.updateSystemSettings = async (req, res) => {
  const allowedFields = [
    "platformName", "platformLogoUrl", "defaultTrialDays", "gstPercent",
    "invoicePrefix", "paymentBankDetails", "paymentUpiId", "paymentContact",
    "maintenanceMode",
  ];
  const updates = Object.fromEntries(
    allowedFields
      .filter((field) => Object.prototype.hasOwnProperty.call(req.body, field))
      .map((field) => [field, req.body[field]]),
  );
  const settings = await PlatformSystemSettings.findOneAndUpdate(
    { key: "platform" },
    { $set: updates },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await writeAudit(req, "system_settings.updated", "PlatformSystemSettings", settings._id);
  return respond(res, settings);
};
