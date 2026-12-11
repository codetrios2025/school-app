const mongoose = require("mongoose");

const libraryLoanSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", default: null, index: true },
    bookId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryBook", required: true, index: true },
    copyId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryCopy", required: true, index: true },
    memberType: { type: String, enum: ["student", "teacher", "staff"], required: true, index: true },
    memberId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    memberName: { type: String, required: true, trim: true, maxlength: 120 },
    issuedAt: { type: Date, required: true, default: Date.now },
    dueAt: { type: Date, required: true, index: true },
    returnedAt: { type: Date, default: null },
    status: { type: String, enum: ["issued", "returned", "lost"], default: "issued", index: true },
    renewalCount: { type: Number, min: 0, default: 0 },
    overdueAlertSentAt: { type: Date, default: null },
    dueTomorrowAlertSentAt: { type: Date, default: null },
    issuedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    returnedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, auditTrail: false },
);

libraryLoanSchema.index(
  { organizationId: 1, branchId: 1, copyId: 1, status: 1 },
  { partialFilterExpression: { status: "issued" }, name: "one_active_library_loan_per_copy" },
);
libraryLoanSchema.index({ organizationId: 1, branchId: 1, memberType: 1, memberId: 1, status: 1 });

module.exports = mongoose.model("LibraryLoan", libraryLoanSchema);
