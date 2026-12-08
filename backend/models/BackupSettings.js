const mongoose = require("mongoose");

const backupSettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    schedule: { type: String, enum: ["disabled", "daily", "weekly"], default: "disabled" },
    dayOfWeek: { type: Number, min: 0, max: 6, default: 0 },
    lastRunAt: { type: Date, default: null },
  },
  { timestamps: true, tenantScope: false },
);

backupSettingsSchema.index({ organizationId: 1, branchId: 1 }, { unique: true });

module.exports = mongoose.model("BackupSettings", backupSettingsSchema);
