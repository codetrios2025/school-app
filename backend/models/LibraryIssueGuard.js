const mongoose = require("mongoose");

const libraryIssueGuardSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    memberType: { type: String, enum: ["student", "teacher", "staff"], required: true },
    memberId: { type: mongoose.Schema.Types.ObjectId, required: true },
    sequence: { type: Number, default: 0 },
  },
  { timestamps: true, auditTrail: false },
);

libraryIssueGuardSchema.index(
  { organizationId: 1, branchId: 1, memberType: 1, memberId: 1 },
  { unique: true, name: "unique_library_issue_guard_per_member" },
);

module.exports = mongoose.model("LibraryIssueGuard", libraryIssueGuardSchema);
