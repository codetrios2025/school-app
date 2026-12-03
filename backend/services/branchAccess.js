const Branch = require("../models/Branch");

const getAccessibleBranches = async (user, roleName) => {
  const filter = {
    organizationId: user.organizationId,
    status: "active",
  };

  if (roleName !== "Org Admin") {
    const assignedIds = Array.isArray(user.branchIds) && user.branchIds.length
      ? user.branchIds
      : [user.branchId || user.schoolId].filter(Boolean);
    if (!assignedIds.length) return [];
    filter._id = { $in: assignedIds };
  }

  return Branch.find(filter).select("_id organizationId name slug isMain").sort({ name: 1 }).lean();
};

const getDefaultBranch = (user, branches, tokenBranchId = null) => {
  const candidates = [user.defaultBranchId, tokenBranchId].filter(Boolean).map(String);
  const hasExplicitMultipleBranches =
    Array.isArray(user.branchIds) && user.branchIds.length > 1;
  if (!hasExplicitMultipleBranches) {
    candidates.push(...[user.branchId, user.schoolId].filter(Boolean).map(String));
  }
  const selected = branches.find((branch) => candidates.includes(String(branch._id)));
  if (selected) return selected;
  return branches.length === 1 ? branches[0] : null;
};

module.exports = { getAccessibleBranches, getDefaultBranch };
