require("dotenv").config();
const mongoose = require("mongoose");
const Role = require("../models/Role");
const User = require("../models/User");
const { roleKeyForName } = require("../utils/roleKey");

const groupKey = (role) => `${role.organizationId ? String(role.organizationId) : "global"}:${roleKeyForName(role.roleKey || role.name)}`;

const mergePermissions = (roles) => {
  const permissions = new Map();
  for (const role of roles) {
    for (const permission of role.permissions || []) {
      const key = `${permission.module}:${permission.action}`;
      if (!permissions.has(key)) permissions.set(key, permission);
    }
  }
  return [...permissions.values()];
};

const buildRoleMergePlan = (roles) => {
  const groups = new Map();
  for (const role of roles) {
    const key = groupKey(role);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(role);
  }
  return [...groups.entries()].map(([key, group]) => {
    const sorted = [...group].sort((left, right) =>
      Number(Boolean(right.isSystem)) - Number(Boolean(left.isSystem)) ||
      new Date(left.createdAt || 0) - new Date(right.createdAt || 0) ||
      String(left._id).localeCompare(String(right._id)));
    const keeper = sorted[0];
    return {
      key,
      roleKey: roleKeyForName(keeper.roleKey || keeper.name),
      keeper,
      duplicates: sorted.slice(1),
      permissions: mergePermissions(sorted),
    };
  });
};

const migrateDuplicateRoles = async ({ apply = false } = {}) => {
  const roles = await Role.collection.find({}).toArray();
  const plan = buildRoleMergePlan(roles);
  const duplicates = plan.flatMap((group) => group.duplicates.map((role) => ({
    keeperId: group.keeper._id,
    duplicateId: role._id,
    roleName: role.name,
    organizationId: role.organizationId || null,
  })));
  const missingKeys = plan.filter((group) =>
    group.keeper.roleKey !== group.roleKey ||
    group.duplicates.some((role) => role.roleKey !== group.roleKey),
  ).length;

  if (!apply) {
    const duplicateAssignments = await Promise.all(duplicates.map(async (duplicate) => ({
      ...duplicate,
      assignedUsers: await User.collection.countDocuments({ roleId: duplicate.duplicateId }),
    })));
    return {
      dryRun: true,
      rolesScanned: roles.length,
      roleKeysToSet: missingKeys,
      duplicatesToMerge: duplicateAssignments,
    };
  }

  for (const group of plan) {
    await Role.collection.updateOne(
      { _id: group.keeper._id },
      { $set: { roleKey: group.roleKey, permissions: group.permissions } },
    );
    for (const duplicate of group.duplicates) {
      await User.collection.updateMany(
        { roleId: duplicate._id },
        { $set: { roleId: group.keeper._id } },
      );
      await Role.collection.deleteOne({ _id: duplicate._id });
    }
  }

  await Role.collection.createIndex(
    { organizationId: 1, roleKey: 1 },
    {
      unique: true,
      partialFilterExpression: { roleKey: { $type: "string" } },
      name: "unique_organization_role_key",
    },
  );
  return {
    dryRun: false,
    rolesScanned: roles.length,
    roleKeysSet: missingKeys,
    duplicatesMerged: duplicates.length,
  };
};

module.exports = { buildRoleMergePlan, mergePermissions, migrateDuplicateRoles };

if (require.main === module) {
  const apply = process.argv.includes("--apply");
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required to migrate duplicate roles.");
  mongoose.connect(process.env.MONGO_URI)
    .then(() => migrateDuplicateRoles({ apply }))
    .then((summary) => {
      console.log(`${apply ? "Role migration applied" : "Role migration dry run"}:`);
      console.log(JSON.stringify(summary, null, 2));
    })
    .catch((error) => {
      console.error("Duplicate role migration failed:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState) await mongoose.disconnect();
    });
}
