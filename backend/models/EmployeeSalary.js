const mongoose = require("mongoose");

const componentSchema = new mongoose.Schema(
  {
    componentId: { type: mongoose.Schema.Types.ObjectId, ref: "SalaryComponent", required: true },
    name: { type: String, trim: true, required: true, maxlength: 80 },
    type: { type: String, enum: ["earning", "deduction", "employer_contribution"], required: true },
    calculation: { type: String, enum: ["fixed_amount", "percent_of_basic"], required: true },
    amountPaise: { type: Number, min: 0, default: 0 },
    rateBps: { type: Number, min: 0, max: 10000, default: 0 },
    taxable: { type: Boolean, default: false },
    statutoryKey: {
      type: String,
      enum: ["", "pf_employee", "pf_employer", "esi_employee", "esi_employer", "professional_tax", "tds_manual", "advance_recovery"],
      default: "",
    },
  },
  { _id: false },
);

const employeeSalarySchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    employeeType: { type: String, enum: ["teacher", "staff"], required: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    effectiveFrom: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    grossPaise: { type: Number, required: true, min: 0 },
    components: { type: [componentSchema], default: [] },
    bankAccount: {
      holderName: { type: String, trim: true, maxlength: 100, default: "" },
      number: { type: String, trim: true, maxlength: 40, default: "" },
      ifsc: { type: String, trim: true, uppercase: true, maxlength: 20, default: "" },
    },
    pan: { type: String, trim: true, uppercase: true, maxlength: 20, default: "" },
    pfNumber: { type: String, trim: true, maxlength: 40, default: "" },
    esiNumber: { type: String, trim: true, maxlength: 40, default: "" },
    paymentMode: { type: String, enum: ["bank_transfer", "cash", "cheque", "other"], default: "bank_transfer" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

employeeSalarySchema.index(
  { organizationId: 1, branchId: 1, employeeType: 1, employeeId: 1, effectiveFrom: 1 },
  { unique: true, name: "unique_employee_salary_revision" },
);

module.exports = mongoose.model("EmployeeSalary", employeeSalarySchema);
