const assert = require("node:assert/strict");
const test = require("node:test");
const ModuleCatalog = require("../models/ModuleCatalog");
const PlatformRole = require("../models/PlatformRole");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const PlatformUser = require("../models/PlatformUser");
const Role = require("../models/Role");
const { seedPlatform, moduleDefinitions } = require("../seeds/platformSeed");
const { ensurePlatformAdmin } = require("../seeds/platformAdminBootstrap");

const fakeCollection = () => {
  const records = new Map();
  const keyFor = (identity) => identity._id || identity.key || identity.role || identity.name;
  return {
    records,
    find: (filter) => ({
      select() { return this; },
      lean: async () => [...records.values()].filter((record) =>
        !filter.name?.$in || filter.name.$in.includes(record.name))
        .map((record) => ({ ...record })),
    }),
    updateOne: async (identity, update, options = {}) => {
      const key = keyFor(identity);
      const existing = records.get(key);
      if (!existing && options.upsert) {
        records.set(key, { ...identity, _id: key, ...(update.$setOnInsert || {}) });
        return { upsertedCount: 1 };
      }
      if (existing && update.$set) Object.assign(existing, update.$set);
      return { matchedCount: existing ? 1 : 0, upsertedCount: 0 };
    },
    deleteOne: async (identity) => {
      const deletedCount = records.delete(keyFor(identity)) ? 1 : 0;
      return { deletedCount };
    },
    findOne: (identity) => ({
      lean: async () => {
        const record = records.get(keyFor(identity));
        return record ? { ...record } : null;
      },
    }),
  };
};

test("platform seed is idempotent and preserves existing Super Admin edits", async (t) => {
  const models = [ModuleCatalog, PlatformRole, PlatformSystemSettings, Role];
  const originals = models.map((Model) => ({
    Model,
    updateOne: Model.updateOne,
    findOne: Model.findOne,
    find: Model.find,
    deleteOne: Model.deleteOne,
  }));
  const stores = new Map();
  for (const Model of models) {
    const fake = fakeCollection();
    stores.set(Model.modelName, fake.records);
    Model.updateOne = fake.updateOne;
    Model.findOne = fake.findOne;
    Model.find = fake.find;
    Model.deleteOne = fake.deleteOne;
  }
  t.after(() => {
    for (const { Model, updateOne, findOne, find, deleteOne } of originals) {
      Model.updateOne = updateOne;
      Model.findOne = findOne;
      Model.find = find;
      Model.deleteOne = deleteOne;
    }
  });

  const first = await seedPlatform();
  const dashboard = stores.get("ModuleCatalog").get("dashboard");
  const payroll = stores.get("ModuleCatalog").get("payroll");
  const library = stores.get("ModuleCatalog").get("library");
  const transport = stores.get("ModuleCatalog").get("transport");
  const communication = stores.get("ModuleCatalog").get("communication");
  const events = stores.get("ModuleCatalog").get("events");
  const certificates = stores.get("ModuleCatalog").get("certificates");
  const teacherRole = stores.get("Role").get("Teacher");
  dashboard.name = "My dashboard label";
  dashboard.defaultEnabled = false;
  communication.status = "coming_soon";
  communication.comingSoon = true;
  events.status = "coming_soon";
  events.comingSoon = true;
  certificates.status = "coming_soon";
  certificates.comingSoon = true;
  teacherRole.permissions = teacherRole.permissions.filter((permission) => permission.module !== "communication");
  const second = await seedPlatform();

  assert.equal(first.modules.created, moduleDefinitions.length);
  assert.equal(first.modules.skipped, 0);
  assert.deepEqual(
    moduleDefinitions.filter(({ status }) => status === "enabled").map(({ key }) => key),
    [
      "dashboard", "classes", "subjects", "students", "teachers", "staff", "assignments",
      "attendance", "staff_attendance", "leave", "attendance_reports", "fees", "notifications", "settings",
      "roles", "academic_year", "exams", "timetable", "portal", "communication",
      "audit_log", "backup_export", "admissions", "certificates", "id_cards", "payroll", "library", "transport", "events",
    ],
  );
  assert.deepEqual(
    moduleDefinitions.filter(({ status }) => status === "coming_soon").map(({ key }) => key),
    [],
  );
  assert.equal(second.modules.created, 0);
  assert.equal(second.modules.filled, 0);
  assert.equal(second.modules.skipped, moduleDefinitions.length);
  assert.equal(stores.get("ModuleCatalog").size, moduleDefinitions.length);
  assert.equal(dashboard.name, "My dashboard label");
  assert.equal(dashboard.defaultEnabled, false);
  assert.equal(stores.get("ModuleCatalog").get("communication").status, "enabled");
  assert.equal(communication.comingSoon, false);
  assert.equal(stores.get("ModuleCatalog").get("events").status, "enabled");
  assert.equal(events.comingSoon, false);
  assert.equal(stores.get("ModuleCatalog").get("certificates").status, "enabled");
  assert.equal(certificates.comingSoon, false);
  assert.equal(teacherRole.permissions.some((permission) =>
    permission.module === "communication" && permission.action === "create"), true);
  assert.equal(teacherRole.permissions.some((permission) =>
    permission.module === "events" && permission.action === "view"), true);
  assert.equal(stores.get("ModuleCatalog").get("backup_export").status, "enabled");
  assert.equal(stores.get("ModuleCatalog").get("admissions").status, "enabled");
  assert.equal(stores.get("ModuleCatalog").get("audit_log").status, "enabled");
  assert.equal(stores.get("ModuleCatalog").get("timetable").status, "enabled");
  assert.equal(payroll.status, "enabled");
  assert.equal(payroll.comingSoon, false);
  assert.equal(library.status, "enabled");
  assert.equal(library.comingSoon, false);
  assert.equal(transport.status, "enabled");
  assert.equal(transport.comingSoon, false);
  assert.equal(stores.get("PlatformRole").size, 3);
  assert.equal(stores.get("PlatformSystemSettings").size, 1);
  assert.equal(stores.get("Role").size, 13);
  assert.equal(stores.get("PlatformSystemSettings").get("platform").defaultTrialDays, 14);
  assert.equal(stores.get("PlatformRole").get("super_admin").permissions[0], "*");
});

test("platform bootstrap creates one Super Admin using the documented environment names", async (t) => {
  const originalFindOne = PlatformUser.findOne;
  const originalCreate = PlatformUser.create;
  let user = null;
  let createCount = 0;
  PlatformUser.findOne = () => ({ select: async () => user });
  PlatformUser.create = async (values) => {
    createCount += 1;
    user = { _id: "platform-user-1", ...values };
    return user;
  };
  t.after(() => {
    PlatformUser.findOne = originalFindOne;
    PlatformUser.create = originalCreate;
  });

  const environment = {
    SUPER_ADMIN_NAME: "Initial Admin",
    SUPER_ADMIN_EMAIL: "ADMIN@example.test",
    SUPER_ADMIN_PASSWORD: "Strong$Password123",
  };
  assert.deepEqual(await ensurePlatformAdmin(environment), {
    created: true,
    id: "platform-user-1",
  });
  assert.equal(user.email, "admin@example.test");
  assert.equal(user.role, "super_admin");
  assert.deepEqual(await ensurePlatformAdmin(environment), { created: false });
  assert.equal(createCount, 1);
});
