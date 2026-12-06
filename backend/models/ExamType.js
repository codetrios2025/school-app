const mongoose = require("mongoose");

const examTypeSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    weightage: { type: Number, required: true, min: 0, max: 100 },
    order: { type: Number, required: true, min: 0, default: 0 },
    isActive: { type: Boolean, default: true },
    schoolId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    academicYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicYear",
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);

examTypeSchema.index(
  { schoolId: 1, academicYearId: 1, name: 1 },
  { unique: true, name: "unique_exam_type_per_year" },
);

module.exports = mongoose.model("ExamType", examTypeSchema);
