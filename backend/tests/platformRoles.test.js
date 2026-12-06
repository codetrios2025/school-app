const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const PlatformRole = require("../models/PlatformRole");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const Organization = require("../models/Organization");
const Branch = require("../models/Branch");
const Subscription = require("../models/Subscription");
const Role = require("../models/Role");
const Student = require("../models/Student");
const User = require("../models/User");
const controller = require("../controllers/platformController");
const {
  getPlatformRolePermissions,
} = require("../services/platformRolePermissions");
const { requirePlatformPermission } = require("../middleware/authMiddleware");

const responseStub = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("platform permission defaults grant bounded access and full Super Admin access", async () => {
  assert.deepEqual(await getPlatformRolePermissions("super_admin"), ["*"]);
  const support = await getPlatformRolePermissions("support");
  assert.ok(support.includes("organizations:view"));
  assert.ok(support.includes("support:edit"));
  assert.equal(support.includes("subscriptions:view"), false);
});

test("platform permission middleware denies a role without the required action", () => {
  const response = responseStub();
  let continued = false;
  requirePlatformPermission("invoices:edit")(
    { user: { userType: "platform", role: "billing", permissions: ["invoices:view"] } },
    response,
    () => { continued = true; },
  );
  assert.equal(response.statusCode, 403);
  assert.equal(continued, false);
});

test("role permission updates audit the previous and new values", async () => {
  const originalFindOne = PlatformRole.findOne;
  const originalFindOneAndUpdate = PlatformRole.findOneAndUpdate;
  const originalAuditCreate = PlatformAuditLog.create;
  let audit;
  PlatformRole.findOne = () => ({
    lean: async () => ({ permissions: ["support:view"] }),
  });
  PlatformRole.findOneAndUpdate = async (_filter, update) => ({
    _id: "0123456789abcdef01234567",
    role: update.$set.role,
    name: update.$set.name,
    description: update.$set.description,
    permissions: update.$set.permissions,
    isSystem: update.$set.isSystem,
  });
  PlatformAuditLog.create = async (entry) => {
    audit = entry;
    return entry;
  };
  const response = responseStub();

  try {
    await controller.updatePlatformRole(
      {
        params: { role: "support" },
        body: { permissions: ["organizations:view", "support:edit"] },
        user: { id: "0123456789abcdef01234568", email: "admin@example.test", role: "super_admin" },
        ip: "127.0.0.1",
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.data.permissions, ["organizations:view", "support:edit"]);
    assert.equal(audit.action, "platform_role.permissions_changed");
    assert.deepEqual(audit.details.previousPermissions, ["support:view"]);
    assert.deepEqual(audit.details.permissions, ["organizations:view", "support:edit"]);
  } finally {
    PlatformRole.findOne = originalFindOne;
    PlatformRole.findOneAndUpdate = originalFindOneAndUpdate;
    PlatformAuditLog.create = originalAuditCreate;
  }
});

test("Super Admin role policy cannot be edited", async () => {
  const response = responseStub();
  await controller.updatePlatformRole(
    { params: { role: "super_admin" }, body: { permissions: [] } },
    response,
  );
  assert.equal(response.statusCode, 409);
});

test("platform-user creation reports the exact invalid field before persistence", async () => {
  for (const [body, expected] of [
    [{ name: "", email: "valid@example.test", password: "temporary123", role: "support" }, /Name is required/],
    [{ name: "Support", email: "invalid", password: "temporary123", role: "support" }, /Email must be a valid email address/],
    [{ name: "Support", email: "valid@example.test", password: "short", role: "support" }, /Password must be between 8 and 128 characters/],
    [{ name: "Support", email: "valid@example.test", password: "temporary123", role: "Support" }, /Platform role must be/],
  ]) {
    const response = responseStub();
    await controller.createPlatformUser({ body }, response);
    assert.equal(response.statusCode, 400);
    assert.match(response.body.message, expected);
  }
});

test("organization details query roles only for the requested organization", async () => {
  const originals = {
    organization: Organization.findOne,
    branches: Branch.find,
    subscription: Subscription.findOne,
    roles: Role.find,
    students: Student.countDocuments,
    users: User.countDocuments,
  };
  const organizationId = "0123456789abcdef01234567";
  let roleFilter;
  Organization.findOne = () => ({
    lean: async () => ({ _id: organizationId, name: "School", slug: "school" }),
  });
  Branch.find = () => ({ sort: () => ({ lean: async () => [] }) });
  Subscription.findOne = () => ({
    sort: () => ({
      populate: () => ({ lean: async () => null }),
    }),
  });
  Role.find = (filter) => {
    roleFilter = filter;
    return {
      select: () => ({ sort: () => ({ lean: async () => [{ name: "Teacher", permissions: [] }] }) }),
    };
  };
  Student.countDocuments = async () => 4;
  User.countDocuments = async () => 5;
  const response = responseStub();

  try {
    await controller.getOrganizationDetails({ params: { id: organizationId } }, response);
    assert.deepEqual(roleFilter, { organizationId });
    assert.equal(response.body.data.roles[0].name, "Teacher");
    assert.equal(response.body.data.usage.students, 4);
  } finally {
    Organization.findOne = originals.organization;
    Branch.find = originals.branches;
    Subscription.findOne = originals.subscription;
    Role.find = originals.roles;
    Student.countDocuments = originals.students;
    User.countDocuments = originals.users;
  }
});

test("impersonation chooses an active organization branch and writes an audit log", async (t) => {
  const originals = {
    organization: Organization.findOne,
    subscription: Subscription.findOne,
    roles: Role.findOne,
    users: User.findOne,
    branches: Branch.find,
    audit: PlatformAuditLog.create,
    secret: process.env.JWT_SECRET,
  };
  const organizationId = "0123456789abcdef01234567";
  const branchA = { _id: "1123456789abcdef01234567", name: "Main" };
  const branchB = { _id: "2123456789abcdef01234567", name: "North" };
  const orgAdminRole = { _id: "3123456789abcdef01234567", name: "Org Admin" };
  const admin = {
    _id: "4123456789abcdef01234567",
    name: "Org Admin",
    email: "admin@example.test",
    role: "admin",
    organizationId,
    defaultBranchId: "5123456789abcdef01234567",
    branchId: "5123456789abcdef01234567",
    schoolId: "5123456789abcdef01234567",
  };
  const auditEntries = [];
  process.env.JWT_SECRET = "test-secret";
  Organization.findOne = () => ({
    lean: async () => ({ _id: organizationId, status: "active" }),
  });
  Subscription.findOne = () => ({
    sort: () => ({ lean: async () => ({ status: "active" }) }),
  });
  Role.findOne = () => ({ select: async () => orgAdminRole });
  User.findOne = () => ({ select: async () => admin });
  Branch.find = () => ({
    sort: () => ({ lean: async () => [branchA, branchB] }),
  });
  PlatformAuditLog.create = async (entry) => {
    auditEntries.push(entry);
    return entry;
  };
  t.after(() => {
    Organization.findOne = originals.organization;
    Subscription.findOne = originals.subscription;
    Role.findOne = originals.roles;
    User.findOne = originals.users;
    Branch.find = originals.branches;
    PlatformAuditLog.create = originals.audit;
    if (originals.secret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originals.secret;
  });
  const response = responseStub();

  await controller.impersonateOrganization(
    {
      params: { id: organizationId },
      user: { id: "5123456789abcdef01234568", email: "platform@example.test", name: "Platform Admin" },
      ip: "127.0.0.1",
    },
    response,
  );

  const payload = jwt.verify(response.body.data.token, process.env.JWT_SECRET);
  assert.equal(payload.branchId, branchA._id);
  assert.deepEqual(response.body.data.user.branchIds, [branchA._id, branchB._id]);
  assert.equal(auditEntries[0].action, "organization.impersonation_started");
});

test("impersonation explains when an organization has no active branch", async (t) => {
  const originals = {
    organization: Organization.findOne,
    subscription: Subscription.findOne,
    roles: Role.findOne,
    users: User.findOne,
    branches: Branch.find,
  };
  Organization.findOne = () => ({
    lean: async () => ({ _id: "0123456789abcdef01234567", status: "active" }),
  });
  Subscription.findOne = () => ({
    sort: () => ({ lean: async () => ({ status: "active" }) }),
  });
  Role.findOne = () => ({ select: async () => ({ _id: "1123456789abcdef01234567", name: "Org Admin" }) });
  User.findOne = () => ({ select: async () => ({ _id: "2123456789abcdef01234567" }) });
  Branch.find = () => ({
    sort: () => ({ lean: async () => [] }),
  });
  t.after(() => {
    Organization.findOne = originals.organization;
    Subscription.findOne = originals.subscription;
    Role.findOne = originals.roles;
    User.findOne = originals.users;
    Branch.find = originals.branches;
  });
  const response = responseStub();

  await controller.impersonateOrganization(
    { params: { id: "0123456789abcdef01234567" }, user: { id: "3123456789abcdef01234567" } },
    response,
  );

  assert.equal(response.statusCode, 409);
  assert.match(response.body.message, /no active branch/i);
});
