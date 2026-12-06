const mongoose = require("mongoose");

const examSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    examTypeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ExamType",
      required: true,
      index: true,
    },
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      required: true,
      index: true,
    },
    section: { type: String, required: true, trim: true, maxlength: 40 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: {
      type: String,
      enum: ["draft", "ongoing", "marks_entry", "published"],
      default: "draft",
      required: true,
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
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

examSchema.index(
  { schoolId: 1, academicYearId: 1, classId: 1, examTypeId: 1 },
  { unique: true, name: "one_exam_type_per_class_year" },
);

module.exports = mongoose.model("Exam", examSchema);
