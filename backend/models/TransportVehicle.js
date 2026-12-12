const mongoose = require("mongoose");

const transportDocumentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["insurance", "fitness", "pollution", "permit", "road_tax"], required: true },
    fileName: { type: String, trim: true, maxlength: 255, default: "" },
    storageKey: { type: String, select: false, default: "" },
    expiresAt: { type: Date, default: null },
  },
  { _id: true, tenantScope: false, auditTrail: false },
);

const transportVehicleSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    registrationNumber: { type: String, trim: true, uppercase: true, required: true, maxlength: 20 },
    type: { type: String, enum: ["bus", "van", "auto"], required: true },
    make: { type: String, trim: true, maxlength: 80, default: "" },
    model: { type: String, trim: true, maxlength: 80, default: "" },
    seatingCapacity: { type: Number, min: 1, max: 200, required: true },
    fuelType: { type: String, enum: ["diesel", "petrol", "cng", "electric", "other"], default: "diesel" },
    status: { type: String, enum: ["active", "in_repair", "retired"], default: "active", index: true },
    documents: { type: [transportDocumentSchema], default: [] },
    gpsDeviceId: { type: String, trim: true, maxlength: 100, default: "" },
  },
  { timestamps: true },
);

transportVehicleSchema.index(
  { organizationId: 1, branchId: 1, registrationNumber: 1 },
  { unique: true, name: "unique_transport_vehicle_registration_per_branch" },
);

module.exports = mongoose.model("TransportVehicle", transportVehicleSchema);
