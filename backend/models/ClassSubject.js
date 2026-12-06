const mongoose = require("mongoose");

const classSubjectSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Branch",
      required: true,
      index: true,
    },
    schoolId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    academicYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicYear",
      required: true,
      index: true,
    },
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      required: true,
      index: true,
    },
    sectionId: { type: String, required: true, trim: true, maxlength: 40 },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
    },
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    periodsPerWeek: { type: Number, min: 1, max: 60 },
  },
  { timestamps: true },
);

classSubjectSchema.index(
  {
    organizationId: 1,
    branchId: 1,
    academicYearId: 1,
    classId: 1,
    sectionId: 1,
    subjectId: 1,
  },
  { unique: true, name: "unique_class_subject_per_section_and_year" },
);

module.exports = mongoose.model("ClassSubject", classSubjectSchema);
