const mongoose = require("mongoose");

const libraryTransactionSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    kind: { type: String, enum: ["issued", "returned", "renewed", "lost", "damaged", "reserved", "reservation_ready", "fine_assessed", "fine_paid", "fine_waived", "reversed"], required: true, index: true },
    loanId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryLoan", default: null, index: true },
    bookId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryBook", default: null },
    copyId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryCopy", default: null, index: true },
    fineId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryFine", default: null },
    sourceFeeId: { type: mongoose.Schema.Types.ObjectId, ref: "Fee", default: null, immutable: true },
    reservationId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryReservation", default: null },
    memberType: { type: String, enum: ["student", "teacher", "staff"], default: null, index: true },
    memberId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    memberName: { type: String, trim: true, maxlength: 120, default: "" },
    amountPaise: { type: Number, min: 0, default: 0 },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryTransaction", default: null, immutable: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    occurredAt: { type: Date, required: true, default: Date.now, immutable: true },
  },
  { timestamps: true, versionKey: false },
);

libraryTransactionSchema.index({ organizationId: 1, branchId: 1, createdAt: -1 });
libraryTransactionSchema.index({ organizationId: 1, branchId: 1, copyId: 1, createdAt: -1 });
libraryTransactionSchema.index({ organizationId: 1, branchId: 1, memberType: 1, memberId: 1, createdAt: -1 });
libraryTransactionSchema.index(
  { organizationId: 1, branchId: 1, sourceFeeId: 1 },
  { unique: true, partialFilterExpression: { sourceFeeId: { $type: "objectId" } } },
);
libraryTransactionSchema.pre("save", function rejectTransactionRewrite() {
  if (!this.isNew) throw Object.assign(new Error("Library transactions are append-only"), { status: 405 });
});
libraryTransactionSchema.pre(
  ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete"],
  function rejectTransactionMutation() {
    throw Object.assign(new Error("Library transactions are append-only"), { status: 405 });
  },
);

module.exports = mongoose.model("LibraryTransaction", libraryTransactionSchema);
