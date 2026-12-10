const mongoose = require("mongoose");

const oneTimeItemSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["bonus", "arrears", "deduction", "reimbursement"], required: true },
    amountPaise: { type: Number, required: true, min: 1 },
    reason: { type: String, trim: true, required: true, maxlength: 500 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, tenantScope: false, auditTrail: false },
);

const payrollEmployeeSchema = new mongoose.Schema(
  {
    employeeType: { type: String, enum: ["teacher", "staff"], required: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, maxlength: 100 },
    employeeCode: { type: String, maxlength: 30, default: "" },
    designation: { type: String, maxlength: 80, default: "" },
    department: { type: String, maxlength: 80, default: "" },
    paidDayHalfUnits: { type: Number, min: 0, default: 0 },
    lopDayHalfUnits: { type: Number, min: 0, default: 0 },
    grossPaise: { type: Number, min: 0, default: 0 },
    deductionsPaise: { type: Number, min: 0, default: 0 },
    netPaise: { type: Number, default: 0 },
    earnings: { type: [mongoose.Schema.Types.Mixed], default: [] },
    deductions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    employerContributions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    oneTimeItems: { type: [oneTimeItemSchema], default: [] },
    recoveredAdvances: { type: [mongoose.Schema.Types.Mixed], default: [] },
    bankAccount: {
      holderName: { type: String, default: "" },
      number: { type: String, default: "" },
      ifsc: { type: String, default: "" },
    },
    pan: { type: String, default: "" },
    paymentMode: { type: String, default: "bank_transfer" },
    warnings: { type: [String], default: [] },
    paymentStatus: { type: String, enum: ["unpaid", "paid"], default: "unpaid" },
    paymentDate: { type: Date, default: null },
    paidMode: { type: String, default: "" },
    recoveryAppliedAt: { type: Date, default: null },
  },
  { timestamps: false },
);

const payrollRunSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    month: { type: String, required: true, match: /^\d{4}-\d{2}$/, index: true },
    daysInMonth: { type: Number, required: true, min: 28, max: 31 },
    status: { type: String, enum: ["draft", "calculated", "approved", "paid", "cancelled"], default: "draft", index: true },
    employees: { type: [payrollEmployeeSchema], default: [] },
    totalGrossPaise: { type: Number, min: 0, default: 0 },
    totalDeductionsPaise: { type: Number, min: 0, default: 0 },
    totalNetPaise: { type: Number, default: 0 },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reopenedReason: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: true },
);

payrollRunSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, month: 1 },
  { unique: true, name: "unique_payroll_run_per_branch_month" },
);

module.exports = mongoose.model("PayrollRun", payrollRunSchema);
