const Student = require("../models/Student");
const User = require("../models/User");
const Subscription = require("../models/Subscription");
const Plan = require("../models/Plan");
const { withTenantContext } = require("../plugins/tenantScope");

const resourceConfig = {
  students: { model: Student, limit: "students" },
  teachers: {
    model: User,
    limit: "teachers",
    filter: { role: "teacher" },
  },
};

const currentUsage = (resource, organizationId) => {
  const { model, filter = {} } = resourceConfig[resource];
  return withTenantContext(
    { organizationId, branchId: null, organizationWide: true },
    () => model.countDocuments(filter),
  );
};

const countNewImportRows = async (resource, rows, organizationId) => {
  if (!Array.isArray(rows) || !rows.length) return 1;
  const emails = [...new Set(rows.map((row) => String(row?.email || "").trim().toLowerCase()).filter(Boolean))];
  if (resource === "students") {
    const admissionNumbers = [...new Set(rows.map((row) => String(row?.admissionNo || "").trim()).filter(Boolean))];
    const [existingStudents, existingUsers] = await withTenantContext(
      { organizationId, branchId: null, organizationWide: true },
      () => Promise.all([
        Student.find({ admissionNo: { $in: admissionNumbers } }).select("admissionNo").lean(),
        User.find({ email: { $in: emails } }).select("email role").lean(),
      ]),
    );
    const admissionSet = new Set(existingStudents.map((student) => student.admissionNo));
    const emailSet = new Set(existingUsers.map((user) => user.email));
    const candidates = new Set();
    for (const row of rows) {
      const email = String(row?.email || "").trim().toLowerCase();
      const admissionNo = String(row?.admissionNo || "").trim();
      if (email && !emailSet.has(email) && !admissionSet.has(admissionNo)) candidates.add(email);
    }
    return candidates.size;
  }

  const employeeIds = [...new Set(rows.map((row) =>
    String(row?.teacherProfile?.employeeId || row?.employeeId || "").trim().toUpperCase(),
  ).filter(Boolean))];
  const [existingByEmail, existingByEmployeeId] = await withTenantContext(
    { organizationId, branchId: null, organizationWide: true },
    () => Promise.all([
      User.find({ email: { $in: emails } }).select("email").lean(),
      User.find({
        role: "teacher",
        "teacherProfile.employeeId": { $in: employeeIds },
      }).select("teacherProfile.employeeId").lean(),
    ]),
  );
  const emailSet = new Set(existingByEmail.map((user) => user.email));
  const employeeSet = new Set(existingByEmployeeId.map((user) =>
    String(user.teacherProfile?.employeeId || "").toUpperCase(),
  ));
  const candidates = new Set();
  for (const row of rows) {
    const email = String(row?.email || "").trim().toLowerCase();
    const employeeId = String(
      row?.teacherProfile?.employeeId || row?.employeeId || "",
    ).trim().toUpperCase();
    if (email && !emailSet.has(email) && !employeeSet.has(employeeId)) candidates.add(email);
  }
  return candidates.size;
};

const enforcePlanLimit = (resource) => async (req, res, next) => {
  const config = resourceConfig[resource];
  if (!config || !req.user?.organizationId) {
    return res.status(403).json({ success: false, message: "Plan limit context is unavailable" });
  }
  try {
    const subscription = await Subscription.findOne({
      organizationId: req.user.organizationId,
    }).sort({ createdAt: -1 }).lean();
    const plan = subscription?.planId ? await Plan.findById(subscription.planId).lean() : null;
    if (!plan) {
      return res.status(403).json({ success: false, message: "No active plan is configured for this organization" });
    }
    if (plan.isUnlimited) return next();

    const requested = Array.isArray(req.body?.rows)
      ? await countNewImportRows(resource, req.body.rows, req.user.organizationId)
      : 1;
    const current = await currentUsage(resource, req.user.organizationId);
    const limit = Number(plan.limits?.[config.limit] || 0);
    if (current + requested > limit) {
      return res.status(403).json({
        success: false,
        code: "PLAN_LIMIT_REACHED",
        message: `Your plan allows ${limit} ${resource}. Upgrade your plan to add more.`,
        data: { resource, current, requested, limit },
      });
    }
    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = { enforcePlanLimit };
