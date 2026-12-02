const { body, param } = require("express-validator");
const { ACTIONS, MODULES } = require("../constants/rolePermissions");

const validPermissionList = (permissions) => {
  if (!Array.isArray(permissions)) return false;
  const seen = new Set();
  for (const permission of permissions) {
    if (
      !permission ||
      !MODULES.includes(permission.module) ||
      !ACTIONS.includes(permission.action)
    ) {
      return false;
    }
    const key = `${permission.module}:${permission.action}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
};

exports.createRoleValidator = [
  body("name").trim().isLength({ min: 2, max: 60 }),
  body("description").optional().isString().isLength({ max: 500 }),
  body("permissions").custom(validPermissionList).withMessage(
    "Permissions must contain unique valid module/action pairs",
  ),
];

exports.updateRoleValidator = [
  param("id").isMongoId().withMessage("Invalid role ID"),
  body().custom((value) =>
    ["name", "description", "permissions"].some((key) =>
      Object.prototype.hasOwnProperty.call(value, key),
    ),
  ).withMessage("Provide at least one role field to update"),
  body("name").optional().trim().isLength({ min: 2, max: 60 }),
  body("description").optional().isString().isLength({ max: 500 }),
  body("permissions").optional().custom(validPermissionList).withMessage(
    "Permissions must contain unique valid module/action pairs",
  ),
];

exports.roleIdValidator = [
  param("id").isMongoId().withMessage("Invalid role ID"),
];

exports.assignRoleValidator = [
  param("userId").isMongoId().withMessage("Invalid user ID"),
  body("roleId").isMongoId().withMessage("Invalid role ID"),
];
