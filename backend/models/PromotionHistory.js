const mongoose = require("mongoose");

const promotionHistorySchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    fromYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicYear",
      required: true,
    },
    toYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicYear",
      required: true,
    },
    fromClassId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      required: true,
    },
    toClassId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      default: null,
    },
    action: {
      type: String,
      enum: ["promoted", "repeated", "left"],
      required: true,
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
  },
  { timestamps: true },
);

promotionHistorySchema.index({ studentId: 1, createdAt: -1 });
promotionHistorySchema.index({ fromYearId: 1, fromClassId: 1, createdAt: -1 });
promotionHistorySchema.index(
  { studentId: 1, fromYearId: 1, toYearId: 1 },
  { unique: true, name: "one_promotion_decision_per_student_year_pair" },
);

module.exports = mongoose.model("PromotionHistory", promotionHistorySchema);
