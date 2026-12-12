const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    method: {
      type: String,
      enum: ["cash", "bank_transfer", "card", "online", "cheque", "other"],
      required: true,
    },
    reference: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    receivedAt: {
      type: Date,
      default: Date.now,
    },
    receivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    submissionId: {
      type: mongoose.Schema.Types.ObjectId,
    },
  },
  { timestamps: true },
);

const paymentSubmissionSchema = new mongoose.Schema(
  {
    amount: { type: Number, required: true, min: 0.01 },
    method: {
      type: String,
      enum: ["cash", "bank_transfer", "card", "online", "cheque", "other"],
      required: true,
    },
    reference: { type: String, trim: true, maxlength: 100 },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      required: true,
    },
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    submittedAt: { type: Date, default: Date.now, required: true },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: Date,
    reviewNote: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

const feeSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      default: null,
      index: true,
    },
    applicationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AdmissionApplication",
      default: null,
      index: true,
    },
    admissionFeeOptionId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    libraryFineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LibraryFine",
      default: null,
      index: true,
    },
    transportAssignmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TransportAssignment",
      default: null,
      index: true,
    },
    transportInvoicePeriod: { type: String, trim: true, maxlength: 30, default: null },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    academicYear: {
      type: String,
      required: true,
      trim: true,
      maxlength: 20,
    },
    academicYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicYear",
      index: true,
    },
    schoolId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    grossAmount: { type: Number, min: 0, default: null },
    concessionAmount: { type: Number, min: 0, default: 0 },
    concessionId: { type: mongoose.Schema.Types.ObjectId, ref: "FeeConcession", default: null },
    currency: {
      type: String,
      required: true,
      default: "INR",
      uppercase: true,
      minlength: 3,
      maxlength: 3,
    },
    dueDate: {
      type: Date,
      required: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    payments: {
      type: [paymentSchema],
      default: [],
    },
    paymentSubmissions: {
      type: [paymentSubmissionSchema],
      default: [],
    },
  },
  { timestamps: true, optimisticConcurrency: true },
);

feeSchema.index({ studentId: 1, academicYear: 1, createdAt: -1 });
feeSchema.index(
  { organizationId: 1, branchId: 1, applicationId: 1, admissionFeeOptionId: 1 },
  { unique: true, partialFilterExpression: { applicationId: { $type: "objectId" }, admissionFeeOptionId: { $type: "objectId" } } },
);
feeSchema.index(
  { organizationId: 1, branchId: 1, transportAssignmentId: 1, transportInvoicePeriod: 1 },
  {
    unique: true,
    partialFilterExpression: {
      transportAssignmentId: { $type: "objectId" },
      transportInvoicePeriod: { $type: "string" },
    },
    name: "unique_transport_invoice_per_period",
  },
);

feeSchema.pre("validate", function validateFeeOwner() {
  if (Boolean(this.studentId) === Boolean(this.applicationId)) {
    this.invalidate("studentId", "A fee must be linked to exactly one student or application.");
  }
});

module.exports = mongoose.model("Fee", feeSchema);
