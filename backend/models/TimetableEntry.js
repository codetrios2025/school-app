const mongoose = require("mongoose");

const timetableEntrySchema = new mongoose.Schema(
  {
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PeriodTemplate",
      required: true,
      index: true,
    },
    classId: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true, index: true },
    section: { type: String, required: true, trim: true, maxlength: 40 },
    day: {
      type: String,
      enum: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
      required: true,
    },
    periodOrder: { type: Number, required: true, min: 1 },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    room: { type: String, trim: true, maxlength: 80, default: "" },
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

timetableEntrySchema.index(
  { schoolId: 1, academicYearId: 1, classId: 1, day: 1, periodOrder: 1 },
  { unique: true, name: "one_class_entry_per_period" },
);
timetableEntrySchema.index(
  { schoolId: 1, academicYearId: 1, teacherId: 1, day: 1, periodOrder: 1 },
  { unique: true, name: "one_teacher_entry_per_period" },
);

module.exports = mongoose.model("TimetableEntry", timetableEntrySchema);
