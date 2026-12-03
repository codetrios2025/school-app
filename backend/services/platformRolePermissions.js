const mongoose = require("mongoose");
const PlatformRole = require("../models/PlatformRole");
const { PLATFORM_ROLE_PERMISSIONS } = require("../constants/platformPermissions");

const getPlatformRolePermissions = async (role) => {
  if (role === "super_admin") return ["*"];
  if (mongoose.connection.readyState !== 1) {
    return PLATFORM_ROLE_PERMISSIONS[role] || [];
  }

  const platformRole = await PlatformRole.findOne({ role }).lean();
  return platformRole?.permissions || PLATFORM_ROLE_PERMISSIONS[role] || [];
};

module.exports = { getPlatformRolePermissions };
