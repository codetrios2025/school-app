const mongoose = require("mongoose");

const payrollAdvanceSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    employeeType: { type: String, enum: ["teacher", "staff"], required: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    reason: { type: String, trim: true, required: true, maxlength: 500 },
    amountPaise: { type: Number, required: true, min: 1 },
    monthlyInstallmentPaise: { type: Number, required: true, min: 1 },
    balancePaise: { type: Number, required: true, min: 0 },
    startMonth: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    status: { type: String, enum: ["active", "closed"], default: "active", index: true },
    closedAt: { type: Date, default: null },
    closeReason: { type: String, trim: true, maxlength: 500, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

payrollAdvanceSchema.index({ organizationId: 1, branchId: 1, employeeType: 1, employeeId: 1, status: 1 });

module.exports = mongoose.model("PayrollAdvance", payrollAdvanceSchema);
