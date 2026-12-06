const assert = require("node:assert/strict");
const test = require("node:test");
const { buildPortalUserUpdate } = require("../migrations/migratePortalBranchAccess");

test("portal account backfill preserves existing defaults and is idempotent", () => {
  const organizationId = "111111111111111111111111";
  const branchA = {
    _id: "222222222222222222222222",
    organizationId,
  };
  const branchB = {
    _id: "333333333333333333333333",
    organizationId,
  };
  const user = {
    organizationId,
    branchId: branchA._id,
    schoolId: branchA._id,
    defaultBranchId: branchA._id,
    branchIds: [branchA._id],
  };
  const update = buildPortalUserUpdate(user, [branchA, branchB]);
  assert.deepEqual(update.branchIds, [branchA._id, branchB._id]);

  const migratedUser = { ...user, ...update };
  assert.deepEqual(buildPortalUserUpdate(migratedUser, [branchA, branchB]), {});
  assert.equal(migratedUser.defaultBranchId, branchA._id);
});

test("portal account backfill does not add branches from another organization", () => {
  const userOrg = "111111111111111111111111";
  const update = buildPortalUserUpdate(
    { organizationId: userOrg, branchIds: [] },
    [
      { _id: "222222222222222222222222", organizationId: userOrg },
      { _id: "333333333333333333333333", organizationId: "444444444444444444444444" },
    ],
  );
  assert.deepEqual(update.branchIds, ["222222222222222222222222"]);
});

test("portal account backfill repairs a legacy single-branch account without child links", () => {
  const branch = {
    _id: "222222222222222222222222",
    organizationId: "111111111111111111111111",
  };
  const update = buildPortalUserUpdate(
    {
      organizationId: branch.organizationId,
      branchId: branch._id,
      schoolId: branch._id,
      branchIds: [],
      defaultBranchId: null,
    },
    [branch],
  );
  assert.deepEqual(update, {
    branchIds: [branch._id],
    defaultBranchId: branch._id,
  });
});

test("portal account backfill removes branch memberships from other organizations", () => {
  const organizationId = "111111111111111111111111";
  const ownBranch = { _id: "222222222222222222222222", organizationId };
  const otherBranch = { _id: "333333333333333333333333", organizationId: "444444444444444444444444" };
  const update = buildPortalUserUpdate(
    {
      organizationId,
      branchId: ownBranch._id,
      schoolId: ownBranch._id,
      branchIds: [ownBranch._id, otherBranch._id],
      defaultBranchId: ownBranch._id,
    },
    [ownBranch, otherBranch],
  );
  assert.deepEqual(update.branchIds, [ownBranch._id]);
});
