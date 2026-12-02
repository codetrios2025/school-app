const mongoose = require("mongoose");

const resultSubjectSchema = new mongoose.Schema(
  {
    scheduleId: { type: mongoose.Schema.Types.ObjectId, ref: "ExamSchedule" },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject" },
    marksObtained: { type: Number, required: true, min: 0 },
    maxMarks: { type: Number, required: true, min: 1 },
    passMarks: { type: Number, required: true, min: 0 },
    grade: { type: String, trim: true, maxlength: 12 },
    remarks: { type: String, trim: true, maxlength: 500, default: "" },
    isAbsent: { type: Boolean, default: false },
    isPassed: { type: Boolean, required: true },
  },
  { _id: false },
);

const examResultSchema = new mongoose.Schema(
  {
    examId: { type: mongoose.Schema.Types.ObjectId, ref: "Exam", required: true, index: true },
    examTypeId: { type: mongoose.Schema.Types.ObjectId, ref: "ExamType", required: true },
    classId: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true, index: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
    total: { type: Number, required: true, min: 0 },
    maxTotal: { type: Number, required: true, min: 1 },
    percentage: { type: Number, required: true, min: 0, max: 100 },
    grade: { type: String, required: true, trim: true, maxlength: 12 },
    gradePoint: { type: Number, required: true, min: 0, max: 10 },
    rank: { type: Number, required: true, min: 1 },
    isPassed: { type: Boolean, required: true },
    subjects: { type: [resultSubjectSchema], default: [] },
    calculatedAt: { type: Date, default: Date.now },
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

examResultSchema.index(
  { schoolId: 1, academicYearId: 1, examId: 1, studentId: 1 },
  { unique: true, name: "one_exam_result_per_student" },
);

module.exports = mongoose.model("ExamResult", examResultSchema);
