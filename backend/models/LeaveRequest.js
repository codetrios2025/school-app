const mongoose = require("mongoose");

const leaveRequestSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    employeeType: { type: String, enum: ["teacher", "staff"], required: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    leaveTypeId: { type: mongoose.Schema.Types.ObjectId, ref: "LeaveType", required: true },
    fromDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    toDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    halfDay: { type: Boolean, default: false },
    halfDaySession: { type: String, enum: ["first", "second"], default: null },
    days: { type: Number, required: true, min: 0.5 },
    reason: { type: String, trim: true, required: true, maxlength: 1000 },
    attachment: { type: String, trim: true, maxlength: 500, default: "" },
    attachmentName: { type: String, trim: true, maxlength: 255, default: "" },
    status: { type: String, enum: ["pending", "approved", "rejected", "cancelled"], default: "pending", index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    approverId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    remarks: { type: String, trim: true, maxlength: 1000, default: "" },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

leaveRequestSchema.index({ organizationId: 1, branchId: 1, employeeType: 1, employeeId: 1, fromDate: 1, toDate: 1, status: 1 });

module.exports = mongoose.model("LeaveRequest", leaveRequestSchema);
