const mongoose = require("mongoose");

const studentEnrollmentSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      required: true,
      index: true,
    },
    academicYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicYear",
      required: true,
      index: true,
    },
    rollNumber: { type: String, required: true, trim: true, maxlength: 50 },
    status: {
      type: String,
      enum: ["enrolled", "promoted", "repeated", "left"],
      default: "enrolled",
      required: true,
    },
    endedAt: Date,
    origin: {
      type: String,
      enum: ["admission", "promotion", "migration_backfill"],
    },
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
  },
  { timestamps: true },
);

studentEnrollmentSchema.index(
  { studentId: 1, academicYearId: 1 },
  { unique: true, name: "one_student_enrollment_per_year" },
);
studentEnrollmentSchema.index(
  { classId: 1, academicYearId: 1, rollNumber: 1 },
  { unique: true, name: "unique_roll_number_per_class_year" },
);

module.exports = mongoose.model("StudentEnrollment", studentEnrollmentSchema);
