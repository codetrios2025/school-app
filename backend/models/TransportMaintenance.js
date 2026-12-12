const mongoose = require("mongoose");

const transportMaintenanceSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportVehicle", required: true, index: true },
    date: { type: Date, required: true, index: true },
    type: { type: String, trim: true, required: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 1000, default: "" },
    cost: { type: Number, min: 0, default: 0 },
    nextDueDate: { type: Date, default: null },
  },
  { timestamps: true },
);

module.exports = mongoose.model("TransportMaintenance", transportMaintenanceSchema);
