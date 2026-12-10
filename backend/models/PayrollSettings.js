const mongoose = require("mongoose");

const payrollSettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    releasePayslipsOnApproval: { type: Boolean, default: true },
    bankCsvNarration: { type: String, trim: true, maxlength: 100, default: "Salary {month}" },
  },
  { timestamps: true },
);

payrollSettingsSchema.index(
  { organizationId: 1, branchId: 1 },
  { unique: true, name: "unique_payroll_settings_branch" },
);

module.exports = mongoose.model("PayrollSettings", payrollSettingsSchema);
