const mongoose = require("mongoose");

const leaveBalanceSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", default: null, index: true },
    year: { type: Number, required: true, min: 2000, max: 2200 },
    employeeType: { type: String, enum: ["teacher", "staff"], required: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    leaveTypeId: { type: mongoose.Schema.Types.ObjectId, ref: "LeaveType", required: true },
    opening: { type: Number, min: 0, default: 0 },
    accrued: { type: Number, min: 0, default: 0 },
    proratedFromDate: { type: Date, default: null },
    used: { type: Number, min: 0, default: 0 },
    adjusted: { type: Number, default: 0 },
    balance: { type: Number, min: 0, default: 0 },
    adjustedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    adjustmentReason: { type: String, trim: true, maxlength: 500, default: "" },
    legacyAdjustmentReason: { type: String, trim: true, maxlength: 500, default: "" },
    legacyAdjustmentDate: { type: Date, default: null },
    adjustments: [{
      amount: { type: Number, required: true },
      reason: { type: String, trim: true, required: true, maxlength: 500 },
      adjustedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      createdAt: { type: Date, default: Date.now },
    }],
  },
  { timestamps: true },
);

leaveBalanceSchema.index(
  { organizationId: 1, branchId: 1, year: 1, employeeType: 1, employeeId: 1, leaveTypeId: 1 },
  { unique: true, name: "unique_employee_leave_balance" },
);

module.exports = mongoose.model("LeaveBalance", leaveBalanceSchema);
