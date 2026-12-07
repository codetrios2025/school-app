const crypto = require("node:crypto");
const Branch = require("../models/Branch");
const Subscription = require("../models/Subscription");
const Plan = require("../models/Plan");
const User = require("../models/User");
const Student = require("../models/Student");
const Role = require("../models/Role");
const SchoolSettings = require("../models/SchoolSettings");
const AcademicYear = require("../models/AcademicYear");
const { withTenantContext } = require("../plugins/tenantScope");
const { seedSystemRoles } = require("../seeds/roleSeed");
const { validateEmail, validateEntityName, validateName, validatePhone } = require("../utils/contactValidation");

const isOrganizationAdmin = (user) => user.roleName === "Org Admin";

const temporaryPassword = () => crypto.randomBytes(12).toString("hex");

const organizationUsers = (organizationId, callback) =>
  withTenantContext(
    { organizationId, branchId: null, organizationWide: true },
    async () => await callback(),
  );

const copyBranchSettings = async (organizationId, mainBranch, branch) => {
  const source = mainBranch
    ? await withTenantContext(
      { organizationId, branchId: mainBranch._id },
      () => SchoolSettings.findOne({ organizationId, branchId: mainBranch._id }).lean(),
    )
    : null;
  const settings = source
    ? { ...source }
    : {
      key: "school",
      schoolName: mainBranch?.name || branch.name,
      email: mainBranch?.email || branch.email,
      phone: mainBranch?.phone || branch.phone,
      address: mainBranch?.address || branch.address,
    };
  for (const field of ["_id", "__v", "createdAt", "updatedAt", "organizationId", "branchId", "schoolId"]) {
    delete settings[field];
  }
  await withTenantContext(
    { organizationId, branchId: branch._id },
    () => SchoolSettings.create(settings),
  );
};

const findBranchAdmin = (organizationId, branchId, roleIds) =>
  organizationUsers(organizationId, () => User.findOne({
    status: "active",
    roleId: { $in: roleIds },
    organizationId,
    $or: [
      { branchIds: branchId },
      { branchId },
      { schoolId: branchId },
    ],
  })
    .select("name email roleId")
    .populate("roleId", "name")
    .lean());

exports.listMine = async (req, res) => {
  const branches = isOrganizationAdmin(req.user)
    ? await Branch.find({ organizationId: req.user.organizationId }).sort({ createdAt: 1 }).lean()
    : req.user.branches || [];
  const branchAdminRoleIds = await Role.find({
    organizationId: req.user.organizationId,
    name: { $in: ["Branch Admin", "Principal"] },
  }).distinct("_id");
  const data = await Promise.all(branches.map(async (branch) => {
    const [studentCount, admin] = await Promise.all([
      withTenantContext(
        { organizationId: req.user.organizationId, branchId: branch._id },
        () => Student.countDocuments({}),
      ),
      findBranchAdmin(req.user.organizationId, branch._id, branchAdminRoleIds),
    ]);
    return {
      ...branch,
      admin: admin ? { name: admin.name, email: admin.email, role: admin.roleId?.name || "User" } : null,
      studentCount,
    };
  }));
  return res.json({ success: true, data });
};

exports.createMine = async (req, res) => {
  if (!isOrganizationAdmin(req.user)) {
    return res.status(403).json({ success: false, message: "Only an Org Admin can create branches" });
  }
  const { name } = req.body;
  const nameError = validateEntityName(name, "Branch name");
  if (nameError) return res.status(400).json({ success: false, message: nameError });
  const adminName = String(req.body.adminName || "").trim();
  const adminEmail = String(req.body.adminEmail || "").trim().toLowerCase();
  const adminNameError = validateName(adminName, "Branch Admin name");
  const adminEmailError = validateEmail(adminEmail, "Branch Admin email");
  const branchPhoneError = validatePhone(req.body.phone || "", "Branch phone", true);
  const branchEmailError = validateEmail(req.body.email || "", "Branch email", true);
  const fieldError = adminNameError || adminEmailError || branchPhoneError || branchEmailError;
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  if (req.body.adminPassword && String(req.body.adminPassword).length < 8) {
    return res.status(400).json({
      success: false,
      message: "Temporary password must be at least 8 characters. Leave it blank to generate one.",
    });
  }
  if (await User.exists({ email: adminEmail })) {
    return res.status(409).json({
      success: false,
      message: "An account already uses this email. Create the branch, then assign that user from the Branch users tab.",
    });
  }
  const subscription = await Subscription.findOne({ organizationId: req.user.organizationId })
    .sort({ createdAt: -1 })
    .lean();
  const plan = subscription?.planId ? await Plan.findById(subscription.planId).lean() : null;
  const count = await Branch.countDocuments({
    organizationId: req.user.organizationId,
    status: "active",
  });
  const branchLimit = Number(plan?.limits?.branches || 0) + (Number(subscription?.extraBranches) || 0);
  if (!plan || (!plan.isUnlimited && count >= branchLimit)) {
    return res.status(400).json({
      success: false,
      code: "PLAN_LIMIT_REACHED",
      message: `Branch limit reached (${count} of ${plan?.isUnlimited ? "Unlimited" : branchLimit}). Request a plan change from My Subscription.`,
    });
  }
  const slug = String(req.body.slug || name)
    .toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  if (!slug) return res.status(400).json({ success: false, message: "Enter a valid branch name or slug." });
  if (await Branch.exists({ organizationId: req.user.organizationId, slug })) {
    return res.status(409).json({ success: false, message: "A branch already uses this slug." });
  }

  const roles = await seedSystemRoles(req.user.organizationId);
  const branchAdminRole = roles.find((role) => role.name === "Branch Admin")
    || await Role.findOne({
      organizationId: req.user.organizationId,
      name: "Branch Admin",
      isSystem: true,
    });
  if (!branchAdminRole) {
    return res.status(500).json({ success: false, message: "Branch Admin role could not be initialized." });
  }

  const mainBranch = await Branch.findOne({
    organizationId: req.user.organizationId,
    isMain: true,
    status: "active",
  }).lean();
  const branch = await Branch.create({
    organizationId: req.user.organizationId,
    name: name.trim(),
    slug,
    address: req.body.address || mainBranch?.address,
    phone: req.body.phone || mainBranch?.phone,
    email: req.body.email || mainBranch?.email,
  });
  const password = String(req.body.adminPassword || "").trim() || temporaryPassword();
  const admin = await withTenantContext(
    { organizationId: req.user.organizationId, branchId: branch._id },
    () => User.create({
      name: adminName,
      email: adminEmail,
      password,
      role: "admin",
      roleId: branchAdminRole._id,
      organizationId: req.user.organizationId,
      branchId: branch._id,
      branchIds: [branch._id],
      defaultBranchId: branch._id,
      schoolId: branch._id,
      mustChangePassword: true,
    }),
  );
  await copyBranchSettings(req.user.organizationId, mainBranch, branch);
  const today = new Date();
  const currentAcademicYear = await AcademicYear.findOne({
    organizationId: req.user.organizationId,
    isCanonical: { $ne: false },
    $or: [
      { isCurrent: true },
      { startDate: { $lte: today }, endDate: { $gte: today } },
    ],
  }).sort({ isCurrent: -1, startDate: -1 }).lean();
  return res.status(201).json({
    success: true,
    data: {
      ...branch.toObject(),
      academicYear: currentAcademicYear,
      firstAdmin: {
        id: String(admin._id),
        name: admin.name,
        email: admin.email,
        temporaryPassword: password,
      },
    },
  });
};

exports.updateMine = async (req, res) => {
  if (!isOrganizationAdmin(req.user)) {
    return res.status(403).json({ success: false, message: "Only an Org Admin can update branches" });
  }
  const branch = await Branch.findOne({
    _id: req.params.id,
    organizationId: req.user.organizationId,
  });
  if (!branch) return res.status(404).json({ success: false, message: "Branch not found" });
  const fieldError = [
    req.body.name !== undefined ? validateEntityName(req.body.name, "Branch name") : null,
    req.body.phone !== undefined ? validatePhone(req.body.phone, "Branch phone", true) : null,
    req.body.email !== undefined ? validateEmail(req.body.email, "Branch email", true) : null,
  ].find(Boolean);
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  if (
    req.body.status &&
    req.body.status !== "active" &&
    branch.status === "active" &&
    await Branch.countDocuments({ organizationId: req.user.organizationId, status: "active" }) <= 1
  ) {
    return res.status(409).json({
      success: false,
      message: "Your organization must have at least one active branch.",
    });
  }
  if (req.body.slug !== undefined) {
    const slug = String(req.body.slug).trim().toLowerCase();
    if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return res.status(400).json({ success: false, message: "Enter a valid branch code." });
    }
    if (await Branch.exists({
      organizationId: req.user.organizationId,
      slug,
      _id: { $ne: branch._id },
    })) {
      return res.status(409).json({ success: false, message: "A branch already uses this code." });
    }
    branch.slug = slug;
  }
  if (req.body.status !== undefined && !["active", "inactive", "suspended"].includes(req.body.status)) {
    return res.status(400).json({ success: false, message: "Choose a valid branch status." });
  }
  for (const field of ["name", "address", "phone", "email", "status"]) {
    if (Object.prototype.hasOwnProperty.call(req.body, field)) branch[field] = req.body[field];
  }
  await branch.save();
  return res.json({ success: true, data: branch });
};

exports.listBranchUsers = async (req, res) => {
  if (!isOrganizationAdmin(req.user)) {
    return res.status(403).json({ success: false, message: "Only an Org Admin can manage branch users." });
  }
  const branch = await Branch.findOne({
    _id: req.params.id,
    organizationId: req.user.organizationId,
  }).select("_id name slug address status createdAt").lean();
  if (!branch) return res.status(404).json({ success: false, message: "Branch not found." });

  const [usersInOrganization, studentCount] = await Promise.all([
    organizationUsers(req.user.organizationId, () =>
      User.find({
        organizationId: req.user.organizationId,
        status: "active",
      }).select("name email role roleId branchIds branchId schoolId defaultBranchId createdAt").populate("roleId", "name").sort({ name: 1 }).lean()),
    withTenantContext(
      { organizationId: req.user.organizationId, branchId: branch._id },
      () => Student.countDocuments({ status: "active" }),
    ),
  ]);
  const branchMembership = [
    { branchIds: branch._id },
    { branchId: branch._id },
    { schoolId: branch._id },
  ];
  const branchUsers = await withTenantContext(null, async () => await User.find({
    status: "active",
    $or: [
      {
        organizationId: req.user.organizationId,
        $or: branchMembership,
      },
      {
        organizationId: null,
        $or: branchMembership,
      },
    ],
  })
    .select("name email role roleId branchIds branchId schoolId defaultBranchId createdAt")
    .populate("roleId", "name")
    .sort({ name: 1 })
    .lean());
  const allUsers = [...new Map(
    [...usersInOrganization, ...branchUsers].map((user) => [String(user._id), user]),
  ).values()];
  const users = allUsers.filter((user) =>
    user.roleId?.name === "Org Admin" ||
    (user.branchIds || []).some((id) => String(id) === String(branch._id)) ||
    String(user.branchId || user.schoolId || "") === String(branch._id),
  );
  const availableUsers = allUsers.filter((user) =>
    user.roleId?.name !== "Org Admin" &&
    !(user.branchIds || []).some((id) => String(id) === String(branch._id)) &&
    String(user.branchId || user.schoolId || "") !== String(branch._id),
  );
  const branchAdmin = users.find((user) =>
    ["Branch Admin", "Principal"].includes(user.roleId?.name),
  );
  return res.json({
    success: true,
    data: {
      branch: {
        ...branch,
        studentCount,
        admin: branchAdmin
          ? { name: branchAdmin.name, email: branchAdmin.email, role: branchAdmin.roleId.name }
          : null,
      },
      users: users.map(({ password, ...user }) => user),
      availableUsers: availableUsers.map(({ password, ...user }) => user),
    },
  });
};

exports.assignBranchUser = async (req, res) => {
  if (!isOrganizationAdmin(req.user)) {
    return res.status(403).json({ success: false, message: "Only an Org Admin can manage branch users." });
  }
  const [branch, user] = await Promise.all([
    Branch.findOne({ _id: req.params.id, organizationId: req.user.organizationId, status: "active" }),
    organizationUsers(req.user.organizationId, () =>
      User.findOne({ _id: req.params.userId, organizationId: req.user.organizationId })),
  ]);
  if (!branch || !user) return res.status(404).json({ success: false, message: "Branch or organization user not found." });
  const role = user.roleId ? await Role.findById(user.roleId).select("name") : null;
  if (role?.name === "Org Admin") {
    return res.status(409).json({ success: false, message: "Org Admins already have access to every active branch." });
  }
  const existingBranchIds = user.branchIds?.length
    ? user.branchIds.map(String)
    : [user.branchId || user.schoolId].filter(Boolean).map(String);
  user.branchIds = [...new Set([...existingBranchIds, String(branch._id)])];
  if (!user.defaultBranchId) user.defaultBranchId = user.branchId || user.schoolId || branch._id;
  if (!user.branchId && !user.schoolId) {
    user.branchId = branch._id;
    user.schoolId = branch._id;
  }
  await withTenantContext(
    { organizationId: user.organizationId, branchId: user.branchId || user.schoolId || null },
    () => user.save(),
  );
  return res.json({ success: true, message: `${user.name} was assigned to ${branch.name}.` });
};

exports.removeBranchUser = async (req, res) => {
  if (!isOrganizationAdmin(req.user)) {
    return res.status(403).json({ success: false, message: "Only an Org Admin can manage branch users." });
  }
  const [branch, user] = await Promise.all([
    Branch.findOne({ _id: req.params.id, organizationId: req.user.organizationId }),
    organizationUsers(req.user.organizationId, () =>
      User.findOne({ _id: req.params.userId, organizationId: req.user.organizationId })),
  ]);
  if (!branch || !user) return res.status(404).json({ success: false, message: "Branch or organization user not found." });
  const belongsToBranch =
    (user.branchIds || []).some((id) => String(id) === String(branch._id)) ||
    String(user.branchId || user.schoolId || "") === String(branch._id);
  if (!belongsToBranch) {
    return res.status(404).json({ success: false, message: "User is not assigned to this branch." });
  }
  const role = user.roleId ? await Role.findById(user.roleId).select("name") : null;
  if (role?.name === "Org Admin") {
    return res.status(409).json({ success: false, message: "Org Admin access is organization-wide and cannot be removed from one branch." });
  }
  const remaining = (user.branchIds || [])
    .filter((id) => String(id) !== String(branch._id))
    .map(String);
  const legacyBranchId = String(user.branchId || user.schoolId || "");
  if (!remaining.length && legacyBranchId !== String(branch._id)) remaining.push(legacyBranchId);
  if (!remaining.length) {
    return res.status(409).json({ success: false, message: "Assign the user to another branch before removing their last branch access." });
  }
  user.branchIds = remaining;
  if (String(user.defaultBranchId || "") === String(branch._id)) {
    user.defaultBranchId = remaining[0];
  }
  if (legacyBranchId === String(branch._id)) {
    user.branchId = remaining[0];
    user.schoolId = remaining[0];
  }
  await withTenantContext(
    { organizationId: user.organizationId, branchId: user.branchId || user.schoolId || null },
    () => user.save(),
  );
  return res.json({ success: true, message: `${user.name}'s access to ${branch.name} was removed.` });
};

exports.resetBranchUserPassword = async (req, res) => {
  if (!isOrganizationAdmin(req.user)) {
    return res.status(403).json({ success: false, message: "Only an Org Admin can reset branch user passwords." });
  }
  const [branch, user] = await Promise.all([
    Branch.findOne({ _id: req.params.id, organizationId: req.user.organizationId }),
    organizationUsers(req.user.organizationId, () =>
      User.findOne({ _id: req.params.userId, organizationId: req.user.organizationId })),
  ]);
  if (!branch || !user) return res.status(404).json({ success: false, message: "Branch or organization user not found." });
  const belongsToBranch =
    (user.branchIds || []).some((id) => String(id) === String(branch._id)) ||
    String(user.branchId || user.schoolId || "") === String(branch._id);
  if (!belongsToBranch) {
    return res.status(404).json({ success: false, message: "User is not assigned to this branch." });
  }
  const password = temporaryPassword();
  user.password = password;
  user.mustChangePassword = true;
  await withTenantContext(
    { organizationId: user.organizationId, branchId: user.branchId || user.schoolId || null },
    () => user.save(),
  );
  return res.json({
    success: true,
    data: { name: user.name, email: user.email, temporaryPassword: password },
  });
};
