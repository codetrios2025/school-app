const mongoose = require("mongoose");

const parentStudentLinkSchema = new mongoose.Schema(
  {
    parentUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },
    relation: { type: String, trim: true, maxlength: 80, default: "Parent" },
    schoolId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  },
  { timestamps: true },
);

parentStudentLinkSchema.index(
  { schoolId: 1, parentUserId: 1, studentId: 1 },
  { unique: true, name: "one_parent_link_per_student" },
);

module.exports = mongoose.model("ParentStudentLink", parentStudentLinkSchema);
