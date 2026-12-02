const mongoose = require("mongoose");

const markSchema = new mongoose.Schema(
  {
    examId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Exam",
      required: true,
      index: true,
    },
    scheduleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ExamSchedule",
      required: true,
    },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    marksObtained: { type: Number, required: true, min: 0 },
    isAbsent: { type: Boolean, default: false },
    remarks: { type: String, trim: true, maxlength: 500, default: "" },
    enteredBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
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

markSchema.index(
  { schoolId: 1, academicYearId: 1, scheduleId: 1, studentId: 1 },
  { unique: true, name: "one_mark_per_student_schedule" },
);

module.exports = mongoose.model("Mark", markSchema);
