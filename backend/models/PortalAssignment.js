const mongoose = require("mongoose");

const portalAssignmentSchema = new mongoose.Schema(
  {
    classId: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true, index: true },
    subjectId: { type: mongoose.Schema.Types.ObjectId, ref: "Subject", required: true },
    teacherId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 4000, default: "" },
    dueDate: { type: Date, required: true, index: true },
    status: { type: String, enum: ["active", "closed"], default: "active", index: true },
    allowLateSubmission: { type: Boolean, default: false },
    allowMarkAsDone: { type: Boolean, default: false },
    maxMarks: { type: Number, min: 0 },
    closedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    attachment: {
      filename: { type: String, trim: true },
      originalName: { type: String, trim: true, maxlength: 255 },
      mimetype: { type: String, trim: true },
      size: { type: Number, min: 0 },
    },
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
