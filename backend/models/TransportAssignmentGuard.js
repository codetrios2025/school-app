const mongoose = require("mongoose");

const transportAssignmentGuardSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    memberType: { type: String, enum: ["student", "teacher", "staff", "route"], required: true },
    memberId: { type: mongoose.Schema.Types.ObjectId, required: true },
    sequence: { type: Number, default: 0 },
  },
  { timestamps: true, tenantScope: false, auditTrail: false },
);

transportAssignmentGuardSchema.index(
  { organizationId: 1, branchId: 1, memberType: 1, memberId: 1 },
  { unique: true, name: "unique_transport_assignment_guard_member" },
);

module.exports = mongoose.model("TransportAssignmentGuard", transportAssignmentGuardSchema);
