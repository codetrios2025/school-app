const assert = require("node:assert/strict");
const test = require("node:test");
const Role = require("../models/Role");
const User = require("../models/User");
const { migrateDuplicateRoles } = require("../migrations/migrateDuplicateRoles");
const { buildRoleMergePlan } = require("../migrations/migrateDuplicateRoles");

test("duplicate role migration keeps system role and merges permissions by tenant key", () => {
  const plan = buildRoleMergePlan([
    {
      _id: "org-admin-custom",
      organizationId: "org-1",
      name: "Accountant",
      permissions: [{ module: "fees", action: "view" }],
      createdAt: new Date("2024-01-02"),
    },
    {
      _id: "org-admin-system",
      organizationId: "org-1",
      name: "Accountant",
      isSystem: true,
      permissions: [{ module: "fees", action: "create" }],
      createdAt: new Date("2024-01-01"),
    },
    {
      _id: "org-2-accountant",
      organizationId: "org-2",
      name: "Accountant",
      permissions: [],
    },
    {
      _id: "global-accountant",
      name: "Accountant",
      permissions: [],
    },
  ]);
  const orgOne = plan.find((group) => String(group.keeper.organizationId) === "org-1");

  assert.equal(plan.length, 3);
  assert.equal(orgOne.keeper._id, "org-admin-system");
  assert.deepEqual(new Set(orgOne.permissions.map(({ action }) => action)), new Set(["view", "create"]));
  assert.equal(orgOne.duplicates[0]._id, "org-admin-custom");
});

test("duplicate role migration reassigns users before deleting a duplicate", async (t) => {
  const originals = [
    [Role.collection, "find", Role.collection.find],
    [Role.collection, "updateOne", Role.collection.updateOne],
    [Role.collection, "deleteOne", Role.collection.deleteOne],
    [Role.collection, "createIndex", Role.collection.createIndex],
    [User.collection, "updateMany", User.collection.updateMany],
  ];
  const order = [];
  Role.collection.find = () => ({
    toArray: async () => [
      { _id: "keeper", organizationId: "org-1", name: "Accountant", isSystem: true, permissions: [] },
      { _id: "duplicate", organizationId: "org-1", name: "Accountant", permissions: [] },
    ],
  });
  Role.collection.updateOne = async () => {};
  User.collection.updateMany = async (filter, update) => {
    order.push("reassign");
    assert.deepEqual(filter, { roleId: "duplicate" });
    assert.deepEqual(update, { $set: { roleId: "keeper" } });
  };
  Role.collection.deleteOne = async () => { order.push("delete"); };
  Role.collection.createIndex = async () => {};
  t.after(() => originals.forEach(([collection, method, implementation]) => {
    collection[method] = implementation;
  }));

  const summary = await migrateDuplicateRoles({ apply: true });

  assert.equal(summary.duplicatesMerged, 1);
  assert.deepEqual(order, ["reassign", "delete"]);
});
