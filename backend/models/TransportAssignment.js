const mongoose = require("mongoose");

const transportAssignmentSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    memberType: { type: String, enum: ["student", "teacher", "staff"], required: true, index: true },
    memberId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    memberName: { type: String, trim: true, required: true, maxlength: 120 },
    routeId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportRoute", required: true, index: true },
    stopId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportStop", required: true },
    shift: { type: String, enum: ["pickup", "dropoff", "both"], required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, default: null },
    feePlanId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportFeePlan", default: null },
    feeStatus: { type: String, enum: ["not_applicable", "active", "stopped"], default: "not_applicable" },
    overriddenCapacity: { type: Boolean, default: false },
    overrideReason: { type: String, trim: true, maxlength: 500, default: "" },
    status: { type: String, enum: ["active", "stopped", "transferred"], default: "active", index: true },
    stoppedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

transportAssignmentSchema.index({ organizationId: 1, branchId: 1, memberType: 1, memberId: 1, status: 1 });
transportAssignmentSchema.index({ organizationId: 1, branchId: 1, routeId: 1, stopId: 1, status: 1 });

module.exports = mongoose.model("TransportAssignment", transportAssignmentSchema);
