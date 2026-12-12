const mongoose = require("mongoose");

const routeStopSchema = new mongoose.Schema(
  {
    stopId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportStop", required: true },
    sequence: { type: Number, min: 1, required: true },
    pickupTime: { type: String, trim: true, maxlength: 5, default: "" },
    dropTime: { type: String, trim: true, maxlength: 5, default: "" },
  },
  { _id: false, tenantScope: false, auditTrail: false },
);

const transportRouteSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    name: { type: String, trim: true, required: true, maxlength: 100 },
    code: { type: String, trim: true, uppercase: true, required: true, maxlength: 20 },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportVehicle", required: true },
    driverProfileId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportStaffProfile", default: null },
    conductorProfileId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportStaffProfile", default: null },
    shift: { type: String, enum: ["morning_pickup", "afternoon_drop", "both"], default: "both" },
    startTime: { type: String, trim: true, maxlength: 5, default: "" },
    status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
    stops: { type: [routeStopSchema], default: [] },
  },
  { timestamps: true },
);

transportRouteSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, code: 1 },
  { unique: true, name: "unique_transport_route_code_per_year" },
);

module.exports = mongoose.model("TransportRoute", transportRouteSchema);
