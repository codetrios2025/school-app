const mongoose = require("mongoose");

const auditSettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    retentionMonths: { type: Number, min: 1, max: 120, default: 12 },
  },
  { timestamps: true, tenantScope: false },
);

auditSettingsSchema.index({ organizationId: 1, branchId: 1 }, { unique: true });

module.exports = mongoose.model("AuditSettings", auditSettingsSchema);
