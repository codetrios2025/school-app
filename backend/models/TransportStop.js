const mongoose = require("mongoose");

const transportStopSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    name: { type: String, trim: true, required: true, maxlength: 100 },
    area: { type: String, trim: true, maxlength: 160, default: "" },
    zone: { type: String, trim: true, maxlength: 80, default: "" },
    distanceKm: { type: Number, min: 0, default: null },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

transportStopSchema.index(
  { organizationId: 1, branchId: 1, name: 1 },
  { unique: true, name: "unique_transport_stop_per_branch" },
);

module.exports = mongoose.model("TransportStop", transportStopSchema);
