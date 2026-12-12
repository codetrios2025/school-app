const mongoose = require("mongoose");

const transportFeePlanSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    name: { type: String, trim: true, required: true, maxlength: 100 },
    basis: { type: String, enum: ["stop", "zone", "distance"], required: true },
    stopId: { type: mongoose.Schema.Types.ObjectId, ref: "TransportStop", default: null },
    zone: { type: String, trim: true, maxlength: 80, default: "" },
    minimumDistanceKm: { type: Number, min: 0, default: null },
    maximumDistanceKm: { type: Number, min: 0, default: null },
    amount: { type: Number, min: 0, required: true },
    frequency: { type: String, enum: ["monthly", "quarterly", "yearly"], default: "monthly" },
    effectiveFrom: { type: Date, required: true },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

transportFeePlanSchema.index({ organizationId: 1, branchId: 1, academicYearId: 1, isActive: 1 });

module.exports = mongoose.model("TransportFeePlan", transportFeePlanSchema);
