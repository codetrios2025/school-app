const mongoose = require("mongoose");

const idCardRecordSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    templateId: { type: mongoose.Schema.Types.ObjectId, ref: "IDCardTemplate", required: true },
    memberType: { type: String, enum: ["student", "staff"], required: true },
    memberId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    cardNumber: { type: String, required: true, trim: true, maxlength: 40 },
    issuedAt: { type: Date, required: true, default: Date.now },
    validUntil: { type: Date, required: true },
    qrToken: { type: String, required: true, select: false },
    status: { type: String, enum: ["active", "lost", "replaced"], default: "active", required: true },
    reissueReason: { type: String, trim: true, maxlength: 500, default: "" },
    replacedRecordId: { type: mongoose.Schema.Types.ObjectId, ref: "IDCardRecord", default: null },
    fields: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    photo: {
      source: { type: String, enum: ["students", "teachers", "id_cards"] },
      originalName: { type: String, trim: true, maxlength: 255 },
      filename: { type: String, trim: true, maxlength: 100 },
      mimeType: { type: String, enum: ["image/jpeg", "image/png", "image/webp"] },
      size: { type: Number, min: 1, max: 2097152 },
    },
  },
  { timestamps: true },
);

idCardRecordSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, cardNumber: 1 },
  { unique: true },
);
idCardRecordSchema.index({ qrToken: 1 }, { unique: true, sparse: true });
idCardRecordSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, memberType: 1, memberId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: "active" } },
);

module.exports = mongoose.model("IDCardRecord", idCardRecordSchema);
