const assert = require("node:assert/strict");
const test = require("node:test");
const Role = require("../models/Role");
const { listRoles } = require("../controllers/roleController");

test("role list seeds and returns Admission Officer for an existing organization", async (t) => {
  const originalFind = Role.find;
  const originalFindOneAndUpdate = Role.findOneAndUpdate;
  const originalUpdateOne = Role.updateOne;
  let filter;
  const seededRoles = [];
  Role.findOneAndUpdate = async (query, update) => {
    const role = {
      ...update.$setOnInsert,
      ...update.$set,
      _id: `system-role-${seededRoles.length}`,
    };
    seededRoles.push(role);
    return role;
  };
  Role.updateOne = async () => ({ acknowledged: true });
  Role.find = (query) => {
    filter = query;
    return {
      sort() {
        return { lean: async () => seededRoles };
      },
    };
  };
  t.after(() => {
    Role.find = originalFind;
    Role.findOneAndUpdate = originalFindOneAndUpdate;
    Role.updateOne = originalUpdateOne;
  });

  const response = {
    statusCode: null,
    body: null,
    status(statusCode) { this.statusCode = statusCode; return this; },
    json(body) { this.body = body; return this; },
  };
  await listRoles({ user: { organizationId: "65a000000000000000000002" } }, response);

  assert.deepEqual(filter, {
    organizationId: "65a000000000000000000002",
    schoolId: null,
  });
  const admissionOfficer = response.body.data.find((role) => role.name === "Admission Officer");
  assert.ok(admissionOfficer);
  assert.ok(admissionOfficer.permissions.some(({ module, action }) => module === "admissions" && action === "view"));
  assert.ok(response.body.data.every((role) =>
    role.organizationId === "65a000000000000000000002"));
});
