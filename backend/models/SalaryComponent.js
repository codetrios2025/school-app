const mongoose = require("mongoose");

const salaryComponentSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    name: { type: String, trim: true, required: true, maxlength: 80 },
    type: { type: String, enum: ["earning", "deduction", "employer_contribution"], required: true },
    calculation: { type: String, enum: ["fixed_amount", "percent_of_basic"], required: true },
    taxable: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    statutoryKey: {
      type: String,
      enum: ["", "pf_employee", "pf_employer", "esi_employee", "esi_employer", "professional_tax", "tds_manual", "advance_recovery"],
      default: "",
    },
    defaultAmountPaise: { type: Number, min: 0, default: 0 },
    defaultRateBps: { type: Number, min: 0, max: 10000, default: 0 },
  },
  { timestamps: true },
);

salaryComponentSchema.index(
  { organizationId: 1, branchId: 1, name: 1 },
  { unique: true, name: "unique_salary_component_name" },
);

module.exports = mongoose.model("SalaryComponent", salaryComponentSchema);
