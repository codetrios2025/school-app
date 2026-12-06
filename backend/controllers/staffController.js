const crypto = require("node:crypto");
const mongoose = require("mongoose");
const Branch = require("../models/Branch");
const Role = require("../models/Role");
const User = require("../models/User");
const { withTenantContext } = require("../plugins/tenantScope");
const { SYSTEM_ROLE_TO_LEGACY_ROLE } = require("../constants/rolePermissions");
const { validateEmail, validateName, validatePhone } = require("../utils/contactValidation");

const withOrganizationUsers = (organizationId, callback) =>
  withTenantContext(
    { organizationId, branchId: null, organizationWide: true },
    async () => await callback(),
  );

const temporaryPassword = () => crypto.randomBytes(12).toString("base64url");
const visibleRoleFilter = (organizationId, roleId) => ({
  _id: roleId,
  schoolId: null,
  $or: [{ organizationId }, { organizationId: null }],
});

const publicUser = (user) => {
  const { password, resetToken, resetExpire, ...safeUser } = user;
  return {
    ...safeUser,
    roleName: user.roleId?.name || "Unassigned",
  };
};

const loadRole = async (organizationId, roleId) => {
  if (!mongoose.Types.ObjectId.isValid(roleId)) return null;
  const role = await Role.findOne(visibleRoleFilter(organizationId, roleId)).lean();
  return role?.name === "Super Admin" ? null : role;
};

const loadAssignedBranches = async (organizationId, role, branchIds) => {
  const query = {
    organizationId,
    status: "active",
  };
  if (role.name === "Org Admin") {
    return Branch.find(query).sort({ createdAt: 1 }).lean();
  }
  if (!Array.isArray(branchIds) || !branchIds.length ||
      branchIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
    return null;
  }
  const branches = await Branch.find({
    ...query,
    _id: { $in: branchIds },
  }).sort({ createdAt: 1 }).lean();
  return branches.length === new Set(branchIds.map(String)).size ? branches : null;
};

const selectStaffFields = (query) => query
  .select("name email phone role roleId status branchId branchIds defaultBranchId mustChangePassword createdAt")
  .populate("roleId", "name")
  .populate("branchIds", "name slug")
  .sort({ name: 1, _id: 1 });

exports.listStaff = async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const search = String(req.query.search || "").trim();
  if (search.length > 100) {
    return res.status(400).json({ success: false, message: "Search must be 100 characters or fewer." });
  }
  const filter = { organizationId: req.user.organizationId };
  if (req.query.status && ["active", "inactive"].includes(req.query.status)) {
    filter.status = req.query.status;
  }
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { name: { $regex: escaped, $options: "i" } },
      { email: { $regex: escaped, $options: "i" } },
      { role: { $regex: escaped, $options: "i" } },
    ];
  }
  const [total, users] = await withOrganizationUsers(req.user.organizationId, () =>
    Promise.all([
      User.countDocuments(filter),
      selectStaffFields(User.find(filter))
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]));
  return res.json({
    success: true,
    data: users.map(publicUser),
    total,
    page,
    limit,
  });
};

exports.createStaffUser = async (req, res) => {
  const { name, email, phone = "", roleId, branchIds = [], defaultBranchId, password } = req.body;
  const fieldError = validateName(name) || validateEmail(email) || validatePhone(phone, "Phone", true);
  if (fieldError) return res.status(400).json({ success: false, message: fieldError });
  if (password !== undefined && (typeof password !== "string" || password.length < 8 || password.length > 128)) {
    return res.status(400).json({ success: false, message: "Temporary password must be between 8 and 128 characters." });
  }

  const role = await loadRole(req.user.organizationId, roleId);
  if (!role) return res.status(400).json({ success: false, message: "Choose an available organization role." });
  const branches = await loadAssignedBranches(req.user.organizationId, role, branchIds);
  if (!branches?.length) {
    return res.status(400).json({ success: false, message: "Select one or more active branches in your organization." });
  }
  const normalizedEmail = email.trim().toLowerCase();
  const exists = await User.exists({ email: normalizedEmail });
  if (exists) return res.status(409).json({ success: false, message: "An account with this email already exists." });

  const assignedIds = branches.map((branch) => branch._id);
  const selectedDefault = assignedIds.find((id) => String(id) === String(defaultBranchId)) || assignedIds[0];
  const generatedPassword = password || temporaryPassword();
  const user = await withTenantContext({
    organizationId: req.user.organizationId,
    branchId: selectedDefault,
  }, () => User.create({
    name: name.trim(),
    email: normalizedEmail,
    phone: phone.trim(),
    password: generatedPassword,
    roleId: role._id,
    role: SYSTEM_ROLE_TO_LEGACY_ROLE[role.name] || "admin",
    organizationId: req.user.organizationId,
    branchId: selectedDefault,
    schoolId: selectedDefault,
    branchIds: assignedIds,
    defaultBranchId: selectedDefault,
    status: "active",
    mustChangePassword: true,
  }));
  const created = await withOrganizationUsers(req.user.organizationId, () =>
    selectStaffFields(User.findOne({ _id: user._id, organizationId: req.user.organizationId })).lean());
  return res.status(201).json({
    success: true,
    data: publicUser(created),
    credentials: {
      name: user.name,
      email: user.email,
      temporaryPassword: generatedPassword,
    },
  });
};

exports.updateStaffUser = async (req, res) => {
  const user = await withOrganizationUsers(req.user.organizationId, () =>
    User.findOne({ _id: req.params.id, organizationId: req.user.organizationId }));
  if (!user) return res.status(404).json({ success: false, message: "User not found." });

  const { name, email, phone, roleId, branchIds, defaultBranchId, status } = req.body;
  if (name !== undefined) {
    const fieldError = validateName(name);
    if (fieldError) return res.status(400).json({ success: false, message: fieldError });
    user.name = name.trim();
  }
  if (email !== undefined) {
    const fieldError = validateEmail(email);
    if (fieldError) return res.status(400).json({ success: false, message: fieldError });
    const normalizedEmail = email.trim().toLowerCase();
    const duplicate = await User.exists({ email: normalizedEmail, _id: { $ne: user._id } });
    if (duplicate) return res.status(409).json({ success: false, message: "An account with this email already exists." });
    user.email = normalizedEmail;
  }
  if (phone !== undefined) {
    const fieldError = validatePhone(phone, "Phone", true);
    if (fieldError) return res.status(400).json({ success: false, message: fieldError });
    user.phone = phone.trim();
  }
  if (status !== undefined) {
    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({ success: false, message: "Choose active or inactive status." });
    }
    if (status === "inactive" && String(user._id) === String(req.user.id)) {
      return res.status(409).json({ success: false, message: "You cannot deactivate your own account." });
    }
    user.status = status;
  }
  let role = user.roleId ? await loadRole(req.user.organizationId, user.roleId) : null;
  if (roleId !== undefined) {
    role = await loadRole(req.user.organizationId, roleId);
    if (!role) return res.status(400).json({ success: false, message: "Choose an available organization role." });
    user.roleId = role._id;
    user.role = SYSTEM_ROLE_TO_LEGACY_ROLE[role.name] || "admin";
  }
  let branches = null;
  if (branchIds !== undefined || roleId !== undefined) {
    branches = await loadAssignedBranches(req.user.organizationId, role, branchIds || user.branchIds);
    if (!branches?.length) {
      return res.status(400).json({ success: false, message: "Select one or more active branches in your organization." });
    }
    user.branchIds = branches.map((branch) => branch._id);
  }
  const branchOptions = branches || user.branchIds;
  if (defaultBranchId !== undefined || branches) {
    const requestedDefaultId = defaultBranchId !== undefined ? defaultBranchId : user.defaultBranchId;
    const defaultId = branchOptions.find((id) => String(id) === String(requestedDefaultId)) || branchOptions[0];
    user.defaultBranchId = defaultId;
    if (!branchOptions.some((id) => String(id) === String(user.branchId))) {
      user.branchId = defaultId;
      user.schoolId = defaultId;
    }
  }
  await withTenantContext({
    organizationId: req.user.organizationId,
    branchId: user.branchId || user.schoolId || null,
  }, () => user.save());
  const updated = await withOrganizationUsers(req.user.organizationId, () =>
    selectStaffFields(User.findOne({ _id: user._id, organizationId: req.user.organizationId })).lean());
  return res.json({ success: true, data: publicUser(updated) });
};

exports.resetStaffPassword = async (req, res) => {
  const user = await withOrganizationUsers(req.user.organizationId, () =>
    User.findOne({ _id: req.params.id, organizationId: req.user.organizationId }));
  if (!user) return res.status(404).json({ success: false, message: "User not found." });
  const password = temporaryPassword();
  user.password = password;
  user.mustChangePassword = true;
  await withTenantContext({
    organizationId: req.user.organizationId,
    branchId: user.branchId || user.schoolId || null,
  }, () => user.save());
  return res.json({
    success: true,
    credentials: { name: user.name, email: user.email, temporaryPassword: password },
  });
};
