const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const TokenBlacklist = require("../models/TokenBlacklist");
const User = require("../models/User");
const Role = require("../models/Role");
const PlatformUser = require("../models/PlatformUser");
const Organization = require("../models/Organization");
const Branch = require("../models/Branch");
const Subscription = require("../models/Subscription");
const Plan = require("../models/Plan");
const ModuleCatalog = require("../models/ModuleCatalog");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const { withTenantContext } = require("../plugins/tenantScope");
const {
  ACTIONS,
  FULL_ACCESS_PERMISSIONS,
  LEGACY_ROLE_TO_SYSTEM_ROLE,
  MODULES,
  SYSTEM_ROLE_BY_NAME,
  SYSTEM_ROLE_TO_LEGACY_ROLE,
} = require("../constants/rolePermissions");
const { getPlatformRolePermissions } = require("../services/platformRolePermissions");
const { getAccessibleBranches, getDefaultBranch } = require("../services/branchAccess");

const permissionSet = (permissions = []) =>
  new Set(permissions.map(({ module, action }) => `${module}:${action}`));

const permissionsForRole = (roleName, role, fallbackRole) =>
  roleName === "Super Admin"
    ? FULL_ACCESS_PERMISSIONS
    : role?.permissions || fallbackRole?.permissions || [];

exports.permissionsForRole = permissionsForRole;

const tenantModuleAvailability = async (organization, subscription) => {
  const plan = subscription?.planId
    ? await Plan.findById(subscription.planId).lean()
    : null;
  const catalog = await ModuleCatalog.find({}).lean();
  const included = new Set(plan?.includedModules || []);
  const overrides = new Map(
    (organization.moduleOverrides || []).map((item) => [item.module, item.enabled]),
  );
  const moduleAvailability = Object.fromEntries(
    catalog.map((module) => [
      module.key,
      !module.comingSoon &&
        (overrides.has(module.key)
          ? overrides.get(module.key)
          : Boolean(plan?.isUnlimited || included.has(module.key))),
    ]),
  );
  return { plan, moduleAvailability };
};

const loadTenantIdentity = async (user, roleName, req, allowBranchSelection = false) => {
  let organizationId = user.organizationId;
  let branchId = user.branchId || user.schoolId;

  if (!organizationId) {
    const defaultOrganization = await Organization.findOne({
      slug: "holychild",
    }).lean();
    const legacyBranch = branchId
      ? await Branch.findById(branchId).select("organizationId").lean()
      : null;
    organizationId = legacyBranch?.organizationId || defaultOrganization?._id;
    if (organizationId) {
      await User.updateOne(
        { _id: user._id, organizationId: null },
        { $set: { organizationId, branchId, schoolId: branchId } },
      );
    }
  }
  if (!organizationId) {
    const error = new Error("Tenant migration is incomplete. Contact the platform administrator.");
    error.status = 503;
    throw error;
  }

  const organization = await Organization.findById(organizationId).lean();
  if (!organization || organization.status !== "active") {
    const error = new Error("This organization is unavailable. Contact the platform administrator.");
    error.status = 403;
    throw error;
  }

  const branches = await getAccessibleBranches({ ...user, organizationId }, roleName);
  const requestedBranchId = allowBranchSelection ? null : req.get?.("x-branch-id");
  let selectedBranch = getDefaultBranch(user, branches, req.authBranchId);
  if (requestedBranchId) {
    if (!mongoose.Types.ObjectId.isValid(requestedBranchId)) {
      const error = new Error("The selected branch is invalid or is not assigned to your account");
      error.status = 403;
      throw error;
    }
    const requestedBranch = branches.find(
      (branch) => String(branch._id) === String(requestedBranchId),
    );
    if (!requestedBranch) {
      const error = new Error("You do not have access to the selected branch");
      error.status = 403;
      throw error;
    }
    selectedBranch = requestedBranch;
  }
  if (!selectedBranch && !allowBranchSelection) {
    const error = new Error("No active branch is configured for this organization");
    error.status = 403;
    throw error;
  }

  const subscription = await Subscription.findOne({ organizationId })
    .sort({ createdAt: -1 })
    .lean();
  if (!subscription || ["suspended"].includes(subscription.status)) {
    const error = new Error("This organization’s subscription is suspended or unavailable");
    error.status = 403;
    throw error;
  }
  const { moduleAvailability } = await tenantModuleAvailability(organization, subscription);
  const subscriptionExpired = subscription.endDate &&
    new Date(subscription.endDate).getTime() < Date.now();

  return {
    organizationId,
    branchId: selectedBranch?._id || null,
    branch: selectedBranch,
    branches,
    organization,
    subscription,
    moduleAvailability,
    tenantReadOnly: Boolean(subscriptionExpired),
    readOnlyReason: subscriptionExpired
      ? "The subscription has expired. Your data is read-only until the subscription is renewed."
      : "",
  };
};

const authenticate = async (req, res, next, expectedUserType) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ message: "No token" });

    if (await TokenBlacklist.exists({ token })) {
      return res.status(401).json({ message: "Token expired" });
    }
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ message: "Invalid token" });
    }

    if (expectedUserType && decoded.userType !== expectedUserType) {
      return res.status(403).json({
        success: false,
        message: `${expectedUserType === "platform" ? "Platform" : "Tenant"} user access is required`,
      });
    }
    const requestPath = req.originalUrl?.split("?")[0] || "";
    const allowBranchSelection =
      req.method === "POST" && requestPath.endsWith("/auth/switch-branch");

    if (decoded.userType === "platform") {
      const platformUser = await PlatformUser.findById(decoded.id).lean();
      if (!platformUser || platformUser.status !== "active") {
        return res.status(403).json({ message: "This platform account is inactive" });
      }

      const platformPermissions = await getPlatformRolePermissions(platformUser.role);
      req.user = {
        id: String(platformUser._id),
        userType: "platform",
        name: platformUser.name,
        email: platformUser.email,
        role: platformUser.role,
        mustChangePassword: platformUser.mustChangePassword !== false,
        permissions: platformPermissions,
      };
      if (
        req.user.mustChangePassword &&
        !(req.method === "POST" && requestPath.endsWith("/platform/auth/change-password"))
      ) {
        return res.status(403).json({
          success: false,
          code: "PASSWORD_CHANGE_REQUIRED",
          message: "Change your platform password before continuing",
        });
      }
      return next();
    }

    if (decoded.impersonatedBy?.id) {
      const impersonator = await PlatformUser.findOne({
        _id: decoded.impersonatedBy.id,
        status: "active",
      }).select("_id");
      if (!impersonator) {
        return res.status(401).json({ message: "The impersonation session is no longer valid" });
      }
    }
    req.authBranchId = decoded.branchId || null;

    const user = await User.findById(decoded.id)
      .select("role roleId schoolId organizationId branchId branchIds defaultBranchId status mustChangePassword name email");
    if (!user) return res.status(401).json({ message: "Account not found" });
    if (user.status !== "active") {
      return res.status(403).json({ message: "This account is inactive" });
    }
    const platformSettings = await PlatformSystemSettings.findOne({ key: "platform" }).lean();
    if (platformSettings?.maintenanceMode) {
      return res.status(503).json({
        success: false,
        code: "PLATFORM_MAINTENANCE",
        message: "The school platform is undergoing maintenance. Please try again later.",
      });
    }

    let role = null;
    if (user.roleId) {
      role = await Role.findById(user.roleId);
      if (
        !role ||
        (role.organizationId &&
          user.organizationId &&
          String(role.organizationId) !== String(user.organizationId)) ||
        (role.schoolId && String(role.schoolId) !== String(user.schoolId))
      ) {
        return res.status(403).json({
          message: "The assigned role is unavailable for this account",
        });
      }
    }

    const roleName = role?.name || LEGACY_ROLE_TO_SYSTEM_ROLE[user.role] || null;
    const fallbackRole = roleName ? SYSTEM_ROLE_BY_NAME.get(roleName) : null;
    const permissions = permissionsForRole(roleName, role, fallbackRole);
    if (!roleName || (!role && !fallbackRole)) {
      return res.status(403).json({
        message: "No permissions are configured for this account",
      });
    }

    const tenant = await loadTenantIdentity(user, roleName, req, allowBranchSelection);
    if (
      role?.organizationId &&
      String(role.organizationId) !== String(tenant.organizationId)
    ) {
      return res.status(403).json({
        message: "The assigned role belongs to another organization",
      });
    }
    req.user = {
      ...decoded,
      id: String(user._id),
      name: user.name,
      email: user.email,
      userType: "tenant",
      role: SYSTEM_ROLE_TO_LEGACY_ROLE[roleName] || user.role,
      legacyRole: user.role,
      roleId: role?._id || null,
      roleName,
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      schoolId: tenant.branchId,
      branchIds: tenant.branches.map((branch) => String(branch._id)),
      branches: tenant.branches,
      mustChangePassword: Boolean(user.mustChangePassword),
      permissions,
      moduleAvailability: tenant.moduleAvailability,
      tenantReadOnly: tenant.tenantReadOnly,
      readOnlyReason: tenant.readOnlyReason,
    };

    if (
      user.mustChangePassword &&
      !decoded.impersonatedBy &&
      !allowBranchSelection &&
      !(req.method === "POST" && req.originalUrl?.split("?")[0].endsWith("/auth/change-password"))
    ) {
      return res.status(403).json({
        success: false,
        code: "PASSWORD_CHANGE_REQUIRED",
        message: "Change your temporary password before continuing",
      });
    }
    if (
      tenant.tenantReadOnly &&
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      !allowBranchSelection &&
      !(req.method === "POST" && req.originalUrl?.split("?")[0].endsWith("/auth/change-password"))
    ) {
      return res.status(403).json({
        success: false,
        code: "SUBSCRIPTION_READ_ONLY",
        message: tenant.readOnlyReason,
      });
    }

    if (allowBranchSelection) return next();
    return withTenantContext(
      { organizationId: tenant.organizationId, branchId: tenant.branchId },
      () => next(),
    );
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: error.status ? error.message : "Unable to authenticate this request",
    });
  }
};

exports.protect = (req, res, next) => authenticate(req, res, next, "tenant");
exports.protectBranchSelection = (req, res, next) =>
  authenticate(req, res, next, "tenant");
exports.protectPlatform = (req, res, next) =>
  authenticate(req, res, next, "platform");

exports.authorize = (module, action, options = {}) => {
  if (!MODULES.includes(module) || !ACTIONS.includes(action)) {
    throw new Error(`Unknown permission: ${module}.${action}`);
  }
  for (const required of options.requireAll || []) {
    if (!MODULES.includes(required.module) || !ACTIONS.includes(required.action)) {
      throw new Error(`Unknown permission: ${required.module}.${required.action}`);
    }
  }

  return (req, res, next) => {
    if (req.user?.userType !== "tenant") {
      return res.status(403).json({
        success: false,
        message: "Tenant permissions are required for this route",
      });
    }
    if (options.selfService && req.user?.id) return next();
    if (
      req.user.tenantReadOnly &&
      !["GET", "HEAD", "OPTIONS"].includes(req.method)
    ) {
      return res.status(403).json({
        success: false,
        code: "SUBSCRIPTION_READ_ONLY",
        message: req.user.readOnlyReason,
      });
    }
    if (
      req.user.moduleAvailability &&
      req.user.moduleAvailability[module] !== true
    ) {
      return res.status(403).json({
        success: false,
        code: "MODULE_NOT_INCLUDED",
        message: "This module is not included in your organization’s plan",
      });
    }
    const requestPath = req.originalUrl?.split("?")[0] || "";
    if (
      req.user?.mustChangePassword &&
      !(req.method === "POST" && requestPath.endsWith("/auth/change-password"))
    ) {
      return res.status(403).json({
        success: false,
        code: "PASSWORD_CHANGE_REQUIRED",
        message: "Change your temporary password before continuing",
      });
    }

    const allowedLegacyRoles = options.legacyRoles;
    if (
      allowedLegacyRoles &&
      !allowedLegacyRoles.includes(req.user.role)
    ) {
      return res.status(403).json({
        success: false,
        message: `You do not have access to ${module}.${action}`,
      });
    }

    const permissions = permissionSet(req.user.permissions);
    const requiredPermissions = [
      { module, action },
      ...(options.requireAll || []),
    ];
    const missingPermission = requiredPermissions.find(
      (required) => !permissions.has(`${required.module}:${required.action}`),
    );
    if (missingPermission) {
      return res.status(403).json({
        success: false,
        message: `You do not have permission to ${missingPermission.action} ${missingPermission.module.replace(/_/g, " ")}`,
      });
    }

    next();
  };
};

exports.requirePlatformPermission = (permission) => (req, res, next) => {
  const requiredPermission =
    typeof permission === "function" ? permission(req) : permission;
  if (req.user?.userType !== "platform") {
    return res.status(403).json({
      success: false,
      message: "Platform user access is required",
    });
  }
  if (
    req.user.role !== "super_admin" &&
    !req.user.permissions?.includes("*") &&
    !req.user.permissions?.includes(requiredPermission)
  ) {
    return res.status(403).json({
      success: false,
      message: "You do not have permission to access this platform feature",
    });
  }
  return next();
};

exports.requireTenantUser = (req, res, next) => {
  if (req.user?.userType !== "tenant") {
    return res.status(403).json({
      success: false,
      message: "Tenant user access is required",
    });
  }
  return next();
};

exports.requireModule = (module) => (req, res, next) => {
  if (
    req.user?.userType !== "tenant" ||
    req.user.moduleAvailability?.[module] !== true
  ) {
    return res.status(403).json({
      success: false,
      code: "MODULE_NOT_INCLUDED",
      message: "This module is not included in your organization’s plan",
    });
  }
  return next();
};
