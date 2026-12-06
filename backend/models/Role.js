const mongoose = require("mongoose");
const { ACTIONS, MODULES } = require("../constants/rolePermissions");

const permissionSchema = new mongoose.Schema(
  {
    module: { type: String, enum: MODULES, required: true },
    action: { type: String, enum: ACTIONS, required: true },
  },
  { _id: false },
);

const roleSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    roleKey: { type: String, trim: true, lowercase: true },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    permissions: {
      type: [permissionSchema],
      default: [],
    },
    isSystem: {
      type: Boolean,
      default: false,
    },
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
  },
  { timestamps: true },
);

roleSchema.set("tenantBranchScoped", false);
roleSchema.set("tenantGlobalReadable", true);
roleSchema.index({ organizationId: 1, name: 1 }, { unique: true });
roleSchema.index(
  { organizationId: 1, roleKey: 1 },
  {
    unique: true,
    partialFilterExpression: { roleKey: { $type: "string" } },
    name: "unique_organization_role_key",
  },
);

module.exports = mongoose.model("Role", roleSchema);
