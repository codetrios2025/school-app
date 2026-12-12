const mongoose = require("mongoose");

const transportChangeRequestSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    assignmentId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportAssignment", required: true, index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    requestedStopId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportStop", required: true },
    requestedRouteId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportRoute", default: null },
    reason: { type: String, trim: true, required: true, maxlength: 500 },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reviewReason: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: true },
);

transportChangeRequestSchema.index({ organizationId: 1, branchId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model("TransportChangeRequest", transportChangeRequestSchema);
