const mongoose = require("mongoose");

const boardingSchema = new mongoose.Schema(
  {
    assignmentId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportAssignment", required: true },
    boarded: { type: Boolean, default: false },
    notedAt: { type: Date, default: Date.now },
  },
  { _id: false, tenantScope: false, auditTrail: false },
);

const transportTripSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    routeId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportRoute", required: true, index: true },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportVehicle", required: true },
    driverProfileId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportStaffProfile", default: null },
    tripDate: { type: Date, required: true, index: true },
    shift: { type: String, enum: ["morning_pickup", "afternoon_drop"], required: true },
    status: { type: String, enum: ["scheduled", "started", "completed", "cancelled"], default: "scheduled", index: true },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
    delayReason: { type: String, trim: true, maxlength: 500, default: "" },
    boarded: { type: [boardingSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

transportTripSchema.index(
  { organizationId: 1, branchId: 1, routeId: 1, tripDate: 1, shift: 1 },
  { unique: true, name: "one_transport_trip_per_route_date_shift" },
);

module.exports = mongoose.model("TransportTrip", transportTripSchema);
