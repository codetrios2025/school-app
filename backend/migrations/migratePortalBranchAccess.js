require("dotenv").config();
require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const User = require("../models/User");
const Student = require("../models/Student");
const Branch = require("../models/Branch");
const ParentStudentLink = require("../models/ParentStudentLink");

const idString = (value) => value == null ? "" : String(value);

const buildPortalUserUpdate = (user, childBranches) => {
  const candidateOrganizations = new Set(childBranches
    .map((branch) => idString(branch.organizationId))
    .filter(Boolean));
  if (!user.organizationId && candidateOrganizations.size > 1) return {};
  const resolvedOrganizationId = user.organizationId ||
    childBranches.find((branch) => branch.organizationId)?.organizationId ||
    null;
  const branches = childBranches.filter((branch) =>
    branch?._id &&
    (!resolvedOrganizationId || !branch.organizationId ||
      idString(branch.organizationId) === idString(resolvedOrganizationId)));
  const allowedBranchIds = new Set(branches.map((branch) => idString(branch._id)));
  const branchIds = [...new Set([
    ...(user.branchIds || []).map(idString).filter((branchId) => allowedBranchIds.has(branchId)),
    ...branches.map((branch) => idString(branch._id)),
  ].filter(Boolean))];
  const firstBranchId = branches[0]?._id || null;
  const set = {};

  if (!user.organizationId && resolvedOrganizationId) set.organizationId = resolvedOrganizationId;
  const preferredBranchId = [user.defaultBranchId, user.branchId, user.schoolId]
    .map(idString)
    .find((branchId) => branchIds.includes(branchId)) || idString(firstBranchId);
  if (preferredBranchId && idString(user.branchId) !== preferredBranchId) {
    set.branchId = preferredBranchId;
  }
  if (preferredBranchId && idString(user.schoolId) !== preferredBranchId) {
    set.schoolId = preferredBranchId;
  }
  if (preferredBranchId && idString(user.defaultBranchId) !== preferredBranchId) {
    set.defaultBranchId = preferredBranchId;
  }
  const currentBranchIds = (user.branchIds || []).map(idString);
  if (
    branchIds.length !== currentBranchIds.length ||
    currentBranchIds.some((branchId) => !branchIds.includes(branchId))
  ) {
    set.branchIds = branchIds;
  }
  return set;
};

const runPortalBranchMigration = async () => {
  const branches = await Branch.collection.find({})
    .project({ _id: 1, organizationId: 1 })
    .toArray();
  const branchById = new Map(branches.map((branch) => [idString(branch._id), branch]));
  const studentBranches = (student) => {
    const branchId = student.branchId || student.schoolId;
    const branch = branchId ? branchById.get(idString(branchId)) : null;
    return [{
      _id: branchId || null,
      organizationId: student.organizationId || branch?.organizationId || null,
    }];
  };

  const summary = { scanned: 0, updated: 0, unchanged: 0, skipped: 0 };
  const users = User.collection.find({ role: { $in: ["student", "parent"] } });
  for await (const user of users) {
    summary.scanned += 1;
    let linkedStudents;
    if (user.role === "student") {
      linkedStudents = await Student.collection.find({ userId: user._id }).toArray();
    } else {
      const links = await ParentStudentLink.collection.find({ parentUserId: user._id })
        .project({ studentId: 1 })
        .toArray();
      linkedStudents = links.length
        ? await Student.collection.find({ _id: { $in: links.map((link) => link.studentId) } }).toArray()
        : [];
    }
    const candidateBranches = linkedStudents.flatMap(studentBranches)
      .filter((branch) => branch._id);
    if (!candidateBranches.length) {
      const fallbackId = user.defaultBranchId || user.branchId || user.schoolId;
      const fallbackBranch = fallbackId
        ? branchById.get(idString(fallbackId))
        : null;
      if (fallbackBranch) candidateBranches.push(fallbackBranch);
    }
    const update = buildPortalUserUpdate(user, candidateBranches);
    if (!Object.keys(update).length) {
      if (!user.branchIds?.length) summary.skipped += 1;
      else summary.unchanged += 1;
      continue;
    }
    await User.collection.updateOne({ _id: user._id }, { $set: update });
    summary.updated += 1;
  }
  return summary;
};

module.exports = { buildPortalUserUpdate, runPortalBranchMigration };

if (require.main === module) {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required to migrate portal branch access.");
  mongoose.connect(process.env.MONGO_URI)
    .then(async () => {
      const summary = await runPortalBranchMigration();
      console.log("Portal branch access migration:", JSON.stringify(summary));
    })
    .catch((error) => {
      console.error("Portal branch access migration failed:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState) await mongoose.disconnect();
    });
}
