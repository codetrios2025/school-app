const assert = require("node:assert/strict");
const test = require("node:test");
const Branch = require("../models/Branch");
const User = require("../models/User");
const { switchBranch } = require("../controllers/authController");
const { getAccessibleBranches, getDefaultBranch } = require("../services/branchAccess");

const organizationId = "65a000000000000000000001";
const branchA = { _id: "65a000000000000000000002", name: "Branch A" };
const branchB = { _id: "65a000000000000000000003", name: "Branch B" };

const branchQuery = (result) => ({
  select() { return this; },
  sort() { return this; },
  lean: async () => result,
});

test("Org Admin receives every active branch in the organization", async (t) => {
  const originalFind = Branch.find;
  Branch.find = (filter) => {
    assert.equal(String(filter.organizationId), organizationId);
    assert.equal(filter.status, "active");
    assert.equal(filter._id, undefined);
    return branchQuery([branchA, branchB]);
  };
  t.after(() => { Branch.find = originalFind; });

  const branches = await getAccessibleBranches({ organizationId, branchIds: [] }, "Org Admin");
  assert.deepEqual(branches, [branchA, branchB]);
});

test("branch-scoped roles only receive assigned active branches", async (t) => {
  const originalFind = Branch.find;
  Branch.find = (filter) => {
    assert.deepEqual(filter._id, { $in: [branchA._id] });
    return branchQuery([branchA]);
  };
  t.after(() => { Branch.find = originalFind; });

  const branches = await getAccessibleBranches(
    { organizationId, branchIds: [branchA._id] },
    "Branch Admin",
  );
  assert.deepEqual(branches, [branchA]);
  assert.equal(branches.some((branch) => branch._id === branchB._id), false);
});

test("multi-branch users need a default when more than one branch is allowed", () => {
  assert.equal(getDefaultBranch({ branchIds: [branchA._id, branchB._id] }, [branchA, branchB]), null);
  assert.equal(
    getDefaultBranch(
      { branchIds: [branchA._id, branchB._id], defaultBranchId: branchB._id },
      [branchA, branchB],
    ),
    branchB,
  );
});

test("branch switching rejects a branch outside the user's allowed list", async () => {
  const response = {
    statusCode: null,
    body: null,
    status(statusCode) { this.statusCode = statusCode; return this; },
    json(body) { this.body = body; return this; },
  };
  await switchBranch(
    { body: { branchId: branchB._id }, user: { branchIds: [branchA._id] } },
    response,
  );
  assert.equal(response.statusCode, 403);
  assert.match(response.body.message, /do not have access/);
});

test("switching to an allowed branch updates the saved default", async (t) => {
  const originalBranchFindOne = Branch.findOne;
  const originalUserFindById = User.findById;
  const originalSecret = process.env.JWT_SECRET;
  const user = {
    _id: "65a000000000000000000004",
    role: "admin",
    save: async () => {},
  };
  Branch.findOne = (filter) => {
    assert.equal(String(filter._id), branchB._id);
    assert.equal(String(filter.organizationId), organizationId);
    return {
      select() { return this; },
      lean: async () => ({ ...branchB, organizationId }),
    };
  };
  User.findById = (id) => {
    assert.equal(String(id), user._id);
    return { select: async () => user };
  };
  process.env.JWT_SECRET = "test-secret";
  t.after(() => {
    Branch.findOne = originalBranchFindOne;
    User.findById = originalUserFindById;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });
  const response = {
    statusCode: null,
    body: null,
    status(statusCode) { this.statusCode = statusCode; return this; },
    json(body) { this.body = body; return this; },
  };

  await switchBranch(
    {
      body: { branchId: branchB._id },
      user: {
        id: user._id,
        role: "admin",
        roleId: "65a000000000000000000005",
        roleName: "Org Admin",
        userType: "tenant",
        organizationId,
        branchIds: [branchA._id, branchB._id],
        branches: [branchA, branchB],
      },
    },
    response,
  );

  assert.equal(response.statusCode, null);
  assert.equal(String(user.defaultBranchId), branchB._id);
  assert.equal(String(user.branchId), branchB._id);
  assert.equal(String(user.schoolId), branchB._id);
  assert.equal(response.body.user.branchId, branchB._id);
});
