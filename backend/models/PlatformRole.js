const mongoose = require("mongoose");
const { PLATFORM_ROLE_DEFINITIONS } = require("../constants/platformPermissions");

const platformRoleSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: PLATFORM_ROLE_DEFINITIONS.map(({ role }) => role),
      required: true,
      unique: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    permissions: [{ type: String, trim: true }],
    isSystem: { type: Boolean, default: true },
  },
  { timestamps: true, tenantScope: false },
);

module.exports = mongoose.model("PlatformRole", platformRoleSchema);
