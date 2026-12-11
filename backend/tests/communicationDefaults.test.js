const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

require("../plugins/registerTenantPlugin");
const Branch = require("../models/Branch");
const CommunicationAlertSetting = require("../models/CommunicationAlertSetting");
const CommunicationProviderSettings = require("../models/CommunicationProviderSettings");
const CommunicationSettings = require("../models/CommunicationSettings");
const CommunicationTemplate = require("../models/CommunicationTemplate");
const ParentPreference = require("../models/ParentPreference");
const controller = require("../controllers/communicationController");
const { withTenantContext } = require("../plugins/tenantScope");
const {
  ALERT_DEFAULTS,
  ensureCommunicationDefaults,
  ensureCommunicationDefaultsForOrganization,
} = require("../services/communication");
const alertCount = Object.keys(ALERT_DEFAULTS).length;
const enabledAlertCount = Object.values(ALERT_DEFAULTS).filter(({ enabled }) => enabled).length;

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const tenantFilter = ({ organizationId, branchId }) => ({
  organizationId,
  branchId: branchId || null,
});

test("communication tenant models register only one compound tenant index", () => {
  for (const Model of [CommunicationSettings, CommunicationProviderSettings]) {
    const tenantIndexes = Model.schema.indexes().filter(([keys]) =>
      keys.organizationId === 1 && keys.branchId === 1 &&
      Object.keys(keys).length === 2);
    assert.equal(tenantIndexes.length, 1, `${Model.modelName} must not register conflicting duplicate indexes`);
    assert.equal(tenantIndexes[0][1].unique, true);
  }
  const alertIndex = CommunicationAlertSetting.schema.indexes().find(([keys]) =>
    keys.organizationId === 1 && keys.branchId === 1 && keys.key === 1 &&
    Object.keys(keys).length === 3);
  assert.equal(alertIndex?.[1].unique, true);
});

test("default initialization failures are logged and both GET endpoints return empty lists", async (t) => {
  const originalUpdateOne = CommunicationTemplate.updateOne;
  const originalConsoleError = console.error;
  const loggedErrors = [];
  CommunicationTemplate.updateOne = async () => {
    throw new Error("default template storage unavailable");
  };
  console.error = (...args) => loggedErrors.push(args);
  t.after(() => {
    CommunicationTemplate.updateOne = originalUpdateOne;
    console.error = originalConsoleError;
  });

  const user = {
    organizationId: new mongoose.Types.ObjectId(),
    branchId: new mongoose.Types.ObjectId(),
  };
  const templates = response();
  await controller.listTemplates({ user }, templates);
  const alerts = response();
  await controller.getAlerts({ user }, alerts);

  assert.equal(templates.statusCode, 200);
  assert.deepEqual(templates.body.data, []);
  assert.match(templates.body.warning, /could not be initialized/i);
  assert.equal(alerts.statusCode, 200);
  assert.deepEqual(alerts.body.data, []);
  assert.match(alerts.body.warning, /could not be initialized/i);
  assert.equal(loggedErrors.length, 2);
  assert.ok(loggedErrors.every((args) => String(args[1]).includes("default template storage unavailable")));
});

test("defaults upsert safely under tenant context and remain unique across branches and organizations", async (t) => {
  const mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([
    Branch.syncIndexes(),
    CommunicationTemplate.syncIndexes(),
    CommunicationAlertSetting.syncIndexes(),
    CommunicationSettings.syncIndexes(),
    CommunicationProviderSettings.syncIndexes(),
    ParentPreference.syncIndexes(),
  ]);
  t.after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  const organizations = [
    new mongoose.Types.ObjectId(),
    new mongoose.Types.ObjectId(),
  ];
  const branches = [
    new mongoose.Types.ObjectId(),
    new mongoose.Types.ObjectId(),
    new mongoose.Types.ObjectId(),
  ];
  const [organizationId, otherOrganizationId] = organizations;
  const [branchId, secondBranchId, otherBranchId] = branches;

  await Branch.create([
    { _id: branchId, organizationId, name: "North", slug: "north" },
    { _id: secondBranchId, organizationId, name: "South", slug: "south" },
    { _id: otherBranchId, organizationId: otherOrganizationId, name: "Main", slug: "main" },
  ]);

  const scopedEnsure = () => withTenantContext({ organizationId, branchId }, () =>
    ensureCommunicationDefaults(organizationId, branchId));
  const [first, concurrent] = await Promise.all([scopedEnsure(), scopedEnsure()]);
  assert.equal(first.templates.length, 3);
  assert.equal(first.alerts.length, alertCount);
  assert.deepEqual(first.alerts.find(({ key }) => key === "admission_enquiry_received_staff").channels, ["inApp"]);
  assert.equal(concurrent.alerts.find(({ key }) => key === "student_absent").enabled, true);
  assert.equal(concurrent.alerts.filter(({ enabled }) => enabled).length, enabledAlertCount);

  await ensureCommunicationDefaults(organizationId, branchId);
  await ensureCommunicationDefaultsForOrganization(organizationId);
  await ensureCommunicationDefaults(otherOrganizationId, otherBranchId);

  const expectedTenants = [
    { organizationId, branchId },
    { organizationId, branchId: secondBranchId },
    { organizationId: otherOrganizationId, branchId: otherBranchId },
  ];
  for (const identity of expectedTenants) {
    const tenantTemplates = await CommunicationTemplate.find(tenantFilter(identity)).lean();
    assert.equal(tenantTemplates.length, 3, JSON.stringify(tenantTemplates.map(({ name, channel, branchId }) => ({
      name, channel, branchId,
    }))));
    assert.equal(await CommunicationAlertSetting.countDocuments(tenantFilter(identity)), alertCount);
    assert.equal(
      await CommunicationAlertSetting.countDocuments({
        ...tenantFilter(identity),
        enabled: true,
      }),
      enabledAlertCount,
    );
  }

  assert.equal(await CommunicationTemplate.countDocuments({ organizationId }), 6);
  assert.equal(await CommunicationAlertSetting.countDocuments({ organizationId }), alertCount * 2);
  assert.equal(await CommunicationTemplate.countDocuments({ organizationId: otherOrganizationId }), 3);
  assert.equal(await CommunicationAlertSetting.countDocuments({ organizationId: otherOrganizationId }), alertCount);

  const getRequest = (tenant) => ({ user: tenant });
  const templateResponse = response();
  await withTenantContext({ organizationId, branchId }, () =>
    controller.listTemplates(getRequest({ organizationId, branchId }), templateResponse));
  const alertResponse = response();
  await withTenantContext({ organizationId, branchId }, () =>
    controller.getAlerts(getRequest({ organizationId, branchId }), alertResponse));
  assert.equal(templateResponse.statusCode, 200);
  assert.equal(templateResponse.body.data.length, 3);
  assert.equal(alertResponse.statusCode, 200);
  assert.equal(alertResponse.body.data.length, alertCount);

  const adminUser = { organizationId, branchId, roleName: "Org Admin" };
  const updateResponse = response();
  await withTenantContext({ organizationId, branchId }, () =>
    controller.updateAlerts({
      user: adminUser,
      body: { alerts: [{ ...alertResponse.body.data[1], enabled: true }] },
    }, updateResponse));
  assert.equal(updateResponse.statusCode, 200, JSON.stringify(updateResponse.body));

  const providerResponse = response();
  await withTenantContext({ organizationId, branchId }, () =>
    controller.saveProviderSettings({
      user: adminUser,
      body: { emailFromName: "North School" },
    }, providerResponse));
  assert.equal(providerResponse.statusCode, 200, JSON.stringify(providerResponse.body));

  const preferenceResponse = response();
  await withTenantContext({ organizationId, branchId }, () =>
    controller.updatePreferences({
      user: { ...adminUser, id: new mongoose.Types.ObjectId() },
      body: { optedOutChannels: ["email"] },
    }, preferenceResponse));
  assert.equal(preferenceResponse.statusCode, 200, JSON.stringify(preferenceResponse.body));
});
