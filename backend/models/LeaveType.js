const mongoose = require("mongoose");

const leaveTypeSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    name: { type: String, trim: true, required: true, maxlength: 60 },
    daysPerYear: { type: Number, min: 0, max: 366, default: 0 },
    paid: { type: Boolean, default: true },
    carryForwardLimit: { type: Number, min: 0, max: 366, default: 0 },
    halfDayAllowed: { type: Boolean, default: true },
    documentRequiredAfterDays: { type: Number, min: 0, max: 366, default: 0 },
    applicableTo: { type: [String], enum: ["teacher", "staff"], default: ["teacher", "staff"] },
    accrual: { type: String, enum: ["yearly", "monthly"], default: "yearly" },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

leaveTypeSchema.index(
  { organizationId: 1, branchId: 1, name: 1 },
  { unique: true, name: "unique_leave_type_name" },
);

module.exports = mongoose.model("LeaveType", leaveTypeSchema);
