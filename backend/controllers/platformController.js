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
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const Role = require("../models/Role");
const User = require("../models/User");
const Student = require("../models/Student");
const { MODULES } = require("../constants/rolePermissions");
const {
  PLATFORM_ACTIONS,
  PLATFORM_MENU_ITEMS,
  PLATFORM_ROLE_DEFINITIONS,
  PLATFORM_PERMISSION_KEYS,
} = require("../constants/platformPermissions");
const { ManualPaymentAdapter } = require("../services/paymentGateway");
const manualPaymentAdapter = new ManualPaymentAdapter();

const respond = (res, data, status = 200) =>
  res.status(status).json({ success: true, data });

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
    const [branchCount, subscription, studentCount] = await Promise.all([
      Branch.countDocuments({ organizationId: organization._id }),
      Subscription.findOne({ organizationId: organization._id }).sort({ createdAt: -1 }).populate("planId", "name").lean(),
      Student.countDocuments({ organizationId: organization._id }),
    ]);
    return { ...organization, branchCount, subscription, studentCount };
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
        .populate("planId", "name price billingCycle")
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
    branches,
    subscription,
    roles,
    usage: { branches: branches.length, students: studentCount, teachers: teacherCount, users },
  });
};

exports.createOrganization = async (req, res) => {
  const { name, contactEmail, contactName, planId } = req.body;
  if (!name || !contactEmail || !req.body.adminName || !req.body.adminEmail) {
    return res.status(400).json({ success: false, message: "Organization and first admin details are required" });
  }
  const email = String(req.body.adminEmail).trim().toLowerCase();
  if (await User.exists({ email })) {
    return res.status(409).json({ success: false, message: "An account already uses this admin email" });
  }
  const plan = planId
    ? await Plan.findOne({ _id: planId, isActive: true })
    : await Plan.findOne({ isUnlimited: true, isActive: true });
  if (!plan) return res.status(400).json({ success: false, message: "Choose an active plan" });
  const slugBase = normalizeSlug(req.body.slug || name);
  let slug = slugBase || `organization-${Date.now()}`;
  let suffix = 1;
  while (await Organization.exists({ slug })) slug = `${slugBase}-${suffix++}`;

  const organization = await Organization.create({
    name,
    slug,
    type: req.body.type || "independent",
    contactName,
    contactEmail,
    contactPhone: req.body.contactPhone,
    createdBy: req.user.id,
  });
  const { seedSystemRoles } = require("../seeds/roleSeed");
  await seedSystemRoles(organization._id);
  const branch = await Branch.create({
    organizationId: organization._id,
    name: req.body.branchName || "Main Campus",
    slug: "main-campus",
    address: req.body.branchAddress,
    isMain: true,
  });
  const startDate = new Date();
  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + (plan.trialDays || 0));
  if (plan.trialDays === 0) endDate.setFullYear(endDate.getFullYear() + 100);
  const subscription = await Subscription.create({
    organizationId: organization._id,
    planId: plan._id,
    status: plan.trialDays > 0 ? "trial" : "active",
    startDate,
    endDate,
    trialEndsAt: plan.trialDays > 0 ? endDate : undefined,
  });
  const orgAdminRole = await Role.findOne({
    name: "Org Admin",
    isSystem: true,
    organizationId: organization._id,
    schoolId: null,
  }).select("_id");
  if (!orgAdminRole) {
    organization.status = "suspended";
    await organization.save();
    return res.status(503).json({
      success: false,
      message: "Org Admin role is not seeded. Run the role seed before onboarding organizations.",
    });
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
    subscription,
    firstAdmin: {
      id: admin._id,
      name: admin.name,
      email: admin.email,
      temporaryPassword,
    },
  }, 201);
};

exports.updateOrganization = async (req, res) => {
  const organization = await Organization.findOne({ _id: req.params.id, deletedAt: null });
  if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
  const allowedFields = ["name", "contactName", "contactEmail", "contactPhone", "logoUrl", "type", "status", "moduleOverrides"];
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
  const organization = await Organization.findById(organizationId);
  if (!organization || organization.status !== "active") {
    return res.status(404).json({ success: false, message: "Active organization not found" });
  }
  const { plan } = await getPlanForOrganization(organizationId);
  const branchCount = await Branch.countDocuments({ organizationId, status: "active" });
  if (!plan || (!plan.isUnlimited && branchCount >= plan.limits.branches)) {
    return res.status(403).json({
      success: false,
      code: "PLAN_LIMIT_REACHED",
      message: "This organization has reached its branch limit. Upgrade the plan to add another branch.",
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

exports.listPlans = async (_req, res) =>
  respond(res, await Plan.find({}).sort({ createdAt: -1 }).lean());

exports.createPlan = async (req, res) => {
  const knownModules = new Set(await ModuleCatalog.distinct("key"));
  if (
    !Array.isArray(req.body.includedModules) ||
    req.body.includedModules.some((module) => !knownModules.has(module))
  ) {
    return res.status(400).json({ success: false, message: "Choose only modules in the platform catalog" });
  }
  const plan = await Plan.create(req.body);
  await writeAudit(req, "plan.created", "Plan", plan._id);
  return respond(res, plan, 201);
};

exports.updatePlan = async (req, res) => {
  const allowedFields = ["name", "description", "price", "currency", "billingCycle", "trialDays", "limits", "includedModules", "isUnlimited", "isActive"];
  const updates = Object.fromEntries(
    allowedFields
      .filter((field) => Object.prototype.hasOwnProperty.call(req.body, field))
      .map((field) => [field, req.body[field]]),
  );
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

exports.listSubscriptions = async (_req, res) =>
  respond(res, await Subscription.find({}).populate("organizationId", "name slug").populate("planId", "name price billingCycle").sort({ createdAt: -1 }).lean());

exports.updateSubscription = async (req, res) => {
  const subscription = await Subscription.findById(req.params.id);
  if (!subscription) return res.status(404).json({ success: false, message: "Subscription not found" });
  const { action } = req.body || {};
  if (action) {
    let auditAction;
    if (action === "change_plan") {
      if (!req.body.planId || !mongoose.Types.ObjectId.isValid(req.body.planId)) {
        return res.status(400).json({ success: false, message: "Choose a valid plan." });
      }
      const plan = await Plan.findOne({ _id: req.body.planId, isActive: true });
      if (!plan) return res.status(400).json({ success: false, message: "Choose an active plan." });
      subscription.planId = plan._id;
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
    } else {
      return res.status(400).json({ success: false, message: "Choose a supported subscription action." });
    }
    await subscription.save();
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
  Object.assign(subscription, updates);
  await subscription.save();
  await writeAudit(req, "subscription.updated", "Subscription", subscription._id, subscription.organizationId);
  return respond(res, subscription);
};

exports.listInvoices = async (_req, res) =>
  respond(res, await PlatformInvoice.find({}).populate("organizationId", "name").sort({ createdAt: -1 }).lean());

exports.exportInvoice = async (req, res) => {
  const invoice = await PlatformInvoice.findById(req.params.id)
    .populate("organizationId", "name")
    .lean();
  if (!invoice) return res.status(404).json({ success: false, message: "Invoice not found" });
  await writeAudit(req, "invoice.exported", "PlatformInvoice", invoice._id, invoice.organizationId?._id || invoice.organizationId);
  return respond(res, invoice);
};

exports.createInvoice = async (req, res) => {
  const { organizationId, items = [], dueDate } = req.body;
  const organization = await Organization.findById(organizationId);
  if (!organization) return res.status(404).json({ success: false, message: "Organization not found" });
  if (!items.length || !dueDate) {
    return res.status(400).json({ success: false, message: "Invoice items and due date are required" });
  }
  const settings = await PlatformSystemSettings.findOne({ key: "platform" }).lean();
  const subtotal = items.reduce((total, item) => total + Number(item.quantity || 1) * Number(item.unitPrice), 0);
  const gstPercent = Number(req.body.gstPercent ?? settings?.gstPercent ?? 0);
  const gstAmount = subtotal * gstPercent / 100;
  const invoice = await PlatformInvoice.create({
    organizationId,
    subscriptionId: req.body.subscriptionId,
    invoiceNumber: `${settings?.invoicePrefix || "SCH"}-${Date.now()}`,
    items: items.map((item) => ({
      ...item,
      quantity: Number(item.quantity || 1),
      amount: Number(item.quantity || 1) * Number(item.unitPrice),
    })),
    subtotal,
    gstPercent,
    gstAmount,
    total: subtotal + gstAmount,
    dueDate,
  });
  await writeAudit(req, "invoice.created", "PlatformInvoice", invoice._id, organizationId);
  return respond(res, invoice, 201);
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
  invoice.status = "paid";
  Object.assign(invoice, await manualPaymentAdapter.recordPayment({
    paymentMethod: req.body.paymentMethod,
    paymentReference: req.body.paymentReference,
  }));
  await invoice.save();
  await writeAudit(req, "invoice.paid", "PlatformInvoice", invoice._id, invoice.organizationId, {
    paymentReference: invoice.paymentReference,
  });
  return respond(res, invoice);
};

exports.updateInvoice = async (req, res) => {
  const invoice = await PlatformInvoice.findById(req.params.id);
  if (!invoice) return res.status(404).json({ success: false, message: "Invoice not found" });
  if (invoice.status !== "pending") {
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
    const dueDate = new Date(req.body.dueDate);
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
  const { name, email, password, role } = req.body;
  if (!name || !email || !password || !["super_admin", "support", "billing"].includes(role)) {
    return res.status(400).json({ success: false, message: "Valid name, email, password, and platform role are required" });
  }
  const user = await PlatformUser.create({
    name,
    email,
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
  for (const field of ["name", "email", "role", "status"]) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) user[field] = req.body[field];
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
    ["name", "description", "category", "defaultEnabled", "comingSoon", "sortOrder"]
      .filter((field) => Object.prototype.hasOwnProperty.call(req.body, field))
      .map((field) => [field, req.body[field]]),
  );
  if (
    existing?.comingSoon &&
    (updates.comingSoon === false || updates.defaultEnabled === true)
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
  const filter = {};
  if (req.query.organizationId) filter.organizationId = req.query.organizationId;
  if (req.query.action) filter.action = req.query.action;
  return respond(res, await PlatformAuditLog.find(filter).sort({ createdAt: -1 }).limit(500).lean());
};

exports.getSystemSettings = async (_req, res) => {
  let settings = await PlatformSystemSettings.findOne({ key: "platform" });
  if (!settings) settings = await PlatformSystemSettings.create({ key: "platform" });
  return respond(res, settings);
};

exports.updateSystemSettings = async (req, res) => {
  const allowedFields = ["platformName", "platformLogoUrl", "defaultTrialDays", "gstPercent", "invoicePrefix", "maintenanceMode"];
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
