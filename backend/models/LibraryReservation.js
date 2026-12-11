const mongoose = require("mongoose");

const libraryReservationSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, default: null },
    bookId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryBook", required: true, index: true },
    memberType: { type: String, enum: ["student", "teacher", "staff"], required: true },
    memberId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    memberName: { type: String, required: true, trim: true, maxlength: 120 },
    status: { type: String, enum: ["queued", "ready", "fulfilled", "cancelled", "expired"], default: "queued", index: true },
    activeReservationKey: { type: String, default: null },
    heldCopyId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryCopy", default: null },
    heldUntil: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

libraryReservationSchema.index(
  { organizationId: 1, branchId: 1, activeReservationKey: 1 },
  { unique: true, partialFilterExpression: { activeReservationKey: { $type: "string" } }, name: "one_active_reservation_per_member_book" },
);
libraryReservationSchema.index({ organizationId: 1, branchId: 1, bookId: 1, status: 1, createdAt: 1 });

module.exports = mongoose.model("LibraryReservation", libraryReservationSchema);
