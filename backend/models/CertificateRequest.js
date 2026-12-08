const mongoose = require("mongoose");
const { CERTIFICATE_TYPE_KEYS } = require("../constants/certificates");

const tcDetailsSchema = new mongoose.Schema(
  {
    dateOfLeaving: Date,
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    conduct: { type: String, trim: true, maxlength: 200, default: "" },
    lastClassStudied: { type: String, trim: true, maxlength: 100, default: "" },
    promotionStatus: { type: String, trim: true, maxlength: 100, default: "" },
    feePaidUpTo: { type: String, trim: true, maxlength: 100, default: "" },
    remarks: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { _id: false },
);

const certificateRequestSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
    type: { type: String, enum: CERTIFICATE_TYPE_KEYS, required: true, index: true },
    reason: { type: String, trim: true, maxlength: 1000, default: "" },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    requesterRole: { type: String, enum: ["parent", "student", "staff"], required: true },
    requestedAt: { type: Date, default: Date.now, required: true },
    status: {
      type: String,
      enum: ["requested", "in_review", "approved", "issued", "rejected", "cancelled"],
      default: "requested",
      index: true,
    },
    remarks: { type: String, trim: true, maxlength: 1000, default: "" },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    decidedAt: { type: Date, default: null },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    issuedAt: { type: Date, default: null },
    certificateNo: { type: String, trim: true, maxlength: 80, default: "" },
    verificationTokenHash: { type: String, select: false, default: "" },
    documentFilename: { type: String, trim: true, maxlength: 100, default: "" },
    templateSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    checkSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    tcDetails: { type: tcDetailsSchema, default: () => ({}) },
    tcStateSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    issueKind: { type: String, enum: ["original", "duplicate", "replacement"], default: "original" },
    replacementOf: { type: mongoose.Schema.Types.ObjectId, ref: "CertificateRequest", default: null },
    cancelledAt: { type: Date, default: null },
    leaveAppliedAt: { type: Date, default: null },
    cancellationReason: { type: String, trim: true, maxlength: 1000, default: "" },
    feeId: { type: mongoose.Schema.Types.ObjectId, ref: "Fee", default: null },
  },
  { timestamps: true },
);

certificateRequestSchema.index(
  { organizationId: 1, branchId: 1, certificateNo: 1 },
  { unique: true, partialFilterExpression: { certificateNo: { $type: "string", $gt: "" } } },
);
certificateRequestSchema.index(
  { organizationId: 1, verificationTokenHash: 1 },
  { unique: true, partialFilterExpression: { verificationTokenHash: { $type: "string", $gt: "" } } },
);
certificateRequestSchema.index({ organizationId: 1, branchId: 1, academicYearId: 1, status: 1, requestedAt: -1 });

module.exports = mongoose.model("CertificateRequest", certificateRequestSchema);
