const jwt = require("jsonwebtoken");
const TokenBlacklist = require("../models/TokenBlacklist");
const User = require("../models/User");
const Role = require("../models/Role");
const {
  ACTIONS,
  FULL_ACCESS_PERMISSIONS,
  LEGACY_ROLE_TO_SYSTEM_ROLE,
  MODULES,
  SYSTEM_ROLE_BY_NAME,
  SYSTEM_ROLE_TO_LEGACY_ROLE,
} = require("../constants/rolePermissions");

const permissionSet = (permissions = []) =>
  new Set(permissions.map(({ module, action }) => `${module}:${action}`));

const permissionsForRole = (roleName, role, fallbackRole) =>
  roleName === "Super Admin"
    ? FULL_ACCESS_PERMISSIONS
    : role?.permissions || fallbackRole?.permissions || [];

exports.permissionsForRole = permissionsForRole;

exports.protect = async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];

  if (!token) return res.status(401).json({ message: "No token" });

  const blacklisted = await TokenBlacklist.findOne({ token });
  if (blacklisted) {
    return res.status(401).json({ message: "Token expired" });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ message: "Invalid token" });
  }

  const user = await User.findById(decoded.id)
    .select("role roleId schoolId status mustChangePassword");
  if (!user) {
    return res.status(401).json({ message: "Account not found" });
  }
  if (user.status !== "active") {
    return res.status(403).json({ message: "This account is inactive" });
  }

  let role = null;
  if (user.roleId) {
    role = await Role.findById(user.roleId);
    if (
      !role ||
      (role.schoolId && String(role.schoolId) !== String(user.schoolId))
    ) {
      return res.status(403).json({
        message: "The assigned role is unavailable for this account",
      });
    }
  }

  const roleName =
    role?.name || LEGACY_ROLE_TO_SYSTEM_ROLE[user.role] || null;
  const fallbackRole = roleName ? SYSTEM_ROLE_BY_NAME.get(roleName) : null;
  const permissions = permissionsForRole(roleName, role, fallbackRole);
  if (!roleName || (!role && !fallbackRole)) {
    return res.status(403).json({
      message: "No permissions are configured for this account",
    });
  }

  req.user = {
    ...decoded,
    id: String(user._id),
    role: SYSTEM_ROLE_TO_LEGACY_ROLE[roleName] || user.role,
    legacyRole: user.role,
    roleId: role?._id || null,
    roleName,
    schoolId: user.schoolId || null,
    mustChangePassword: Boolean(user.mustChangePassword),
    permissions,
  };

  return next();
};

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

    if (options.selfService && req.user?.id) return next();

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
