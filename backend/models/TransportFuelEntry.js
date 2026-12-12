const mongoose = require("mongoose");

const transportFuelEntrySchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportVehicle", required: true, index: true },
    date: { type: Date, required: true, index: true },
    litres: { type: Number, min: 0, required: true },
    amount: { type: Number, min: 0, required: true },
    odometer: { type: Number, min: 0, required: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model("TransportFuelEntry", transportFuelEntrySchema);
