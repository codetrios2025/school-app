const mongoose = require("mongoose");

const promotionRunResultSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true },
    studentName: { type: String, required: true, trim: true },
    action: { type: String, enum: ["promote", "repeat", "left"], required: true },
    status: { type: String, enum: ["promoted", "repeated", "left", "failed"], required: true },
    toClassId: { type: mongoose.Schema.Types.ObjectId, ref: "Class", default: null },
    message: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { _id: false },
);

const promotionRunSchema = new mongoose.Schema(
  {
    fromYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true },
    toYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true },
    fromClassId: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true },
    toClassId: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    schoolId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    status: {
      type: String,
      enum: ["processing", "completed", "completed_with_errors"],
      default: "processing",
      required: true,
    },
    selectedCounts: {
      promote: { type: Number, default: 0 },
      repeat: { type: Number, default: 0 },
      left: { type: Number, default: 0 },
    },
    outcomeCounts: {
      promoted: { type: Number, default: 0 },
      repeated: { type: Number, default: 0 },
      left: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    results: { type: [promotionRunResultSchema], default: [] },
  },
  { timestamps: true },
);

promotionRunSchema.index({ fromYearId: 1, fromClassId: 1, createdAt: -1 });
promotionRunSchema.index({ toYearId: 1, toClassId: 1, createdAt: -1 });

module.exports = mongoose.model("PromotionRun", promotionRunSchema);
