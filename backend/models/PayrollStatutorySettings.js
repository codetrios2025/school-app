const mongoose = require("mongoose");

const slabSchema = new mongoose.Schema(
  {
    fromPaise: { type: Number, min: 0, required: true },
    toPaise: { type: Number, min: 0, default: null },
    amountPaise: { type: Number, min: 0, required: true },
  },
  { _id: false },
);

const payrollStatutorySettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    effectiveFrom: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    pfEmployeeRateBps: { type: Number, min: 0, max: 10000, default: 0 },
    pfEmployerRateBps: { type: Number, min: 0, max: 10000, default: 0 },
    pfWageCeilingPaise: { type: Number, min: 0, default: null },
    esiEmployeeRateBps: { type: Number, min: 0, max: 10000, default: 0 },
    esiEmployerRateBps: { type: Number, min: 0, max: 10000, default: 0 },
    esiWageCeilingPaise: { type: Number, min: 0, default: null },
    professionalTaxSlabs: { type: [slabSchema], default: [] },
    note: { type: String, trim: true, maxlength: 300, default: "Confirm these rates with your accountant." },
  },
  { timestamps: true },
);

payrollStatutorySettingsSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, effectiveFrom: 1 },
  { unique: true, name: "unique_payroll_statutory_effective_date" },
);

module.exports = mongoose.model("PayrollStatutorySettings", payrollStatutorySettingsSchema);
