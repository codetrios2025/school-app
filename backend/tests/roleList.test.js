const assert = require("node:assert/strict");
const test = require("node:test");
const Role = require("../models/Role");
const { listRoles } = require("../controllers/roleController");

test("organization role list excludes global role copies", async (t) => {
  const originalFind = Role.find;
  let filter;
  Role.find = (query) => {
    filter = query;
    return {
      sort() {
        return { lean: async () => [] };
      },
    };
  };
  t.after(() => {
    Role.find = originalFind;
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
  assert.deepEqual(response.body.data, []);
});
