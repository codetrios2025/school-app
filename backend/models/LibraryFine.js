const mongoose = require("mongoose");

const libraryFineSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    bookId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryBook", required: true },
    copyId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryCopy", required: true },
    loanId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryLoan", required: true, index: true },
    memberType: { type: String, enum: ["student", "teacher", "staff"], required: true, index: true },
    memberId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    memberName: { type: String, required: true, trim: true, maxlength: 120 },
    reason: { type: String, enum: ["overdue", "lost", "damaged"], required: true },
    amountPaise: { type: Number, min: 0, required: true },
    status: { type: String, enum: ["unpaid", "invoiced", "paid", "waived"], default: "unpaid", index: true },
    feeId: { type: mongoose.Schema.Types.ObjectId, ref: "Fee", default: null },
    collectedAt: { type: Date, default: null },
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    waivedAt: { type: Date, default: null },
    waivedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    waiverReason: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: true },
);

libraryFineSchema.index({ organizationId: 1, branchId: 1, memberType: 1, memberId: 1, status: 1 });

module.exports = mongoose.model("LibraryFine", libraryFineSchema);
