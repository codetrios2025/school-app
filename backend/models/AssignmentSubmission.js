const mongoose = require("mongoose");

const attachmentSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true },
    originalName: { type: String, required: true, trim: true, maxlength: 255 },
    mimetype: { type: String, required: true, trim: true, maxlength: 100 },
    size: { type: Number, min: 1, required: true },
  },
  { _id: false },
);

const assignmentSubmissionSchema = new mongoose.Schema(
  {
    assignmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PortalAssignment",
      required: true,
      index: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["submitted", "late", "reviewed"],
      required: true,
    },
    text: { type: String, trim: true, maxlength: 10000, default: "" },
    attachments: { type: [attachmentSchema], default: [] },
    submittedAt: { type: Date, required: true, default: Date.now },
    marks: { type: Number, min: 0 },
    teacherComment: { type: String, trim: true, maxlength: 4000, default: "" },
    reviewedAt: Date,
    organizationId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  },
  { timestamps: true },
);

assignmentSubmissionSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, assignmentId: 1, studentId: 1 },
  { unique: true, name: "unique_assignment_submission_per_student" },
);

module.exports = mongoose.model("AssignmentSubmission", assignmentSubmissionSchema);
