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
  const keyFor = (identity) => identity.key || identity.role || identity.name;
  return {
    records,
    updateOne: async (identity, update, options = {}) => {
      const key = keyFor(identity);
      const existing = records.get(key);
      if (!existing && options.upsert) {
        records.set(key, { ...identity, ...(update.$setOnInsert || {}) });
        return { upsertedCount: 1 };
      }
      if (existing && update.$set) Object.assign(existing, update.$set);
      return { matchedCount: existing ? 1 : 0, upsertedCount: 0 };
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
  }));
  const stores = new Map();
  for (const Model of models) {
    const fake = fakeCollection();
    stores.set(Model.modelName, fake.records);
    Model.updateOne = fake.updateOne;
    Model.findOne = fake.findOne;
  }
  t.after(() => {
    for (const { Model, updateOne, findOne } of originals) {
      Model.updateOne = updateOne;
      Model.findOne = findOne;
    }
  });

  const first = await seedPlatform();
  const dashboard = stores.get("ModuleCatalog").get("dashboard");
  dashboard.name = "My dashboard label";
  dashboard.defaultEnabled = false;
  const second = await seedPlatform();

  assert.equal(first.modules.created, moduleDefinitions.length);
  assert.equal(first.modules.skipped, 0);
  assert.deepEqual(
    moduleDefinitions.filter(({ status }) => status === "enabled").map(({ key }) => key),
    [
      "dashboard", "classes", "subjects", "students", "teachers", "assignments",
      "attendance", "attendance_reports", "fees", "notifications", "settings",
      "roles", "academic_year", "exams", "timetable", "portal",
    ],
  );
  assert.deepEqual(
    moduleDefinitions.filter(({ status }) => status === "coming_soon").map(({ key }) => key),
    [
      "communication", "admissions", "certificates", "staff_payroll", "library",
      "transport", "events", "backup_export",
    ],
  );
  assert.equal(second.modules.created, 0);
  assert.equal(second.modules.filled, 0);
  assert.equal(second.modules.skipped, moduleDefinitions.length);
  assert.equal(stores.get("ModuleCatalog").size, moduleDefinitions.length);
  assert.equal(dashboard.name, "My dashboard label");
  assert.equal(dashboard.defaultEnabled, false);
  assert.equal(stores.get("ModuleCatalog").get("communication").status, "coming_soon");
  assert.equal(stores.get("ModuleCatalog").get("backup_export").status, "coming_soon");
  assert.equal(stores.get("ModuleCatalog").get("timetable").status, "enabled");
  assert.equal(stores.get("PlatformRole").size, 3);
  assert.equal(stores.get("PlatformSystemSettings").size, 1);
  assert.equal(stores.get("Role").size, 7);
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
