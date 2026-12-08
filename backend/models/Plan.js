const mongoose = require("mongoose");

const planLimitsSchema = new mongoose.Schema(
  {
    branches: { type: Number, min: 1, default: 1 },
    students: { type: Number, min: 1, default: 500 },
    teachers: { type: Number, min: 1, default: 50 },
    storageGb: { type: Number, min: 1, default: 5 },
    backups: { type: Number, min: 1, default: 7 },
  },
  { _id: false },
);

const planQuotasSchema = new mongoose.Schema(
  {
    monthlySms: { type: Number, min: 0, default: 1000 },
    monthlyWhatsapp: { type: Number, min: 0, default: 1000 },
  },
  { _id: false },
);

const planSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    price: { type: Number, min: 0, required: true, default: 0 },
    currency: { type: String, uppercase: true, default: "INR", maxlength: 3 },
    billingCycle: { type: String, enum: ["monthly", "yearly"], required: true, default: "monthly" },
    trialDays: { type: Number, min: 0, max: 365, default: 14 },
    limits: { type: planLimitsSchema, default: () => ({}) },
    quotas: { type: planQuotasSchema, default: () => ({}) },
    includedModules: [{ type: String, trim: true }],
    isUnlimited: { type: Boolean, default: false },
    isSystem: { type: Boolean, default: false, index: true },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, tenantScope: false },
);

planSchema.index({ name: 1, billingCycle: 1 }, { unique: true });

module.exports = mongoose.model("Plan", planSchema);
