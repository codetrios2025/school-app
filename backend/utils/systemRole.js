const Role = require("../models/Role");
const { LEGACY_ROLE_TO_SYSTEM_ROLE } = require("../constants/rolePermissions");

const getSystemRoleId = async (legacyRole, schoolId = null) => {
  const name = LEGACY_ROLE_TO_SYSTEM_ROLE[legacyRole];
  if (!name) return null;

  const role = await Role.findOne({
    name,
    isSystem: true,
    schoolId: schoolId || null,
  }).select("_id");

  return role?._id || null;
};

module.exports = { getSystemRoleId };
