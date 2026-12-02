const mongoose = require("mongoose");

const portalAssignmentSchema = new mongoose.Schema(
  {
    classId: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true, index: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 4000, default: "" },
    dueDate: { type: Date, required: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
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

portalAssignmentSchema.index(
  { schoolId: 1, academicYearId: 1, classId: 1, dueDate: 1 },
  { name: "portal_assignments_by_class_due_date" },
);

module.exports = mongoose.model("PortalAssignment", portalAssignmentSchema);
