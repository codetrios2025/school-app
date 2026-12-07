const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");

require("../plugins/registerTenantPlugin");

const Announcement = require("../models/Announcement");
const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const CommunicationAlertSetting = require("../models/CommunicationAlertSetting");
const CommunicationSettings = require("../models/CommunicationSettings");
const CommunicationTemplate = require("../models/CommunicationTemplate");
const DeliveryLog = require("../models/DeliveryLog");
const ParentPreference = require("../models/ParentPreference");
const StudentEnrollment = require("../models/StudentEnrollment");
const Subscription = require("../models/Subscription");
const User = require("../models/User");
const { encryptSecret, decryptSecret } = require("../utils/communicationEncryption");
const { sendWithProvider } = require("../services/communicationProviders");
const {
  assertQuota,
  processDeliveryLog,
  queueAnnouncement,
  queueAutomaticAlert,
  resolveAudience,
  renderTemplate,
} = require("../services/communication");
const { listAnnouncements } = require("../controllers/communicationController");

const objectId = () => new mongoose.Types.ObjectId();
const restore = (t, originals) => t.after(() => originals.forEach(
  ([model, method, implementation]) => { model[method] = implementation; },
));
const leanQuery = (result) => ({ lean: async () => result });
const subscriptionQuery = (result) => ({
  sort() { return this; },
  populate() { return this; },
  lean: async () => result,
});
const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.body = payload; return this; },
});

test("communication templates interpolate the supported variables", () => {
  assert.equal(
    renderTemplate("{studentName} · {className} · {date} · {amount} · {schoolName}", {
      studentName: "Riya",
      className: "6-A",
      date: "2026-12-07",
      amount: "INR 500",
      schoolName: "North School",
    }),
    "Riya · 6-A · 2026-12-07 · INR 500 · North School",
  );
});

test("organization communication secrets are authenticated-encrypted", () => {
  const previous = process.env.COMMUNICATION_ENCRYPTION_KEY;
  process.env.COMMUNICATION_ENCRYPTION_KEY = "test-only-encryption-key";
  try {
    const encrypted = encryptSecret("provider-token");
    assert.notEqual(encrypted, "provider-token");
    assert.equal(decryptSecret(encrypted), "provider-token");
    assert.throws(() => decryptSecret(`${encrypted.slice(0, -2)}00`));
  } finally {
    if (previous === undefined) delete process.env.COMMUNICATION_ENCRYPTION_KEY;
    else process.env.COMMUNICATION_ENCRYPTION_KEY = previous;
  }
});

test("external communication defaults to the mock provider", async () => {
  const previous = process.env.COMMUNICATION_PROVIDER_MODE;
  delete process.env.COMMUNICATION_PROVIDER_MODE;
  try {
    const result = await sendWithProvider({
      channel: "email",
      to: "family@example.test",
      subject: "School update",
      body: "Hello",
      organizationId: objectId(),
      branchId: objectId(),
    });
    assert.equal(result.provider, "mock");
  } finally {
    if (previous !== undefined) process.env.COMMUNICATION_PROVIDER_MODE = previous;
  }
});

test("scheduled announcements retain their scheduled quota date and tenant", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const userId = objectId();
  const announcementId = objectId();
  const plannedDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const originals = [
    [User, "find", User.find],
    [ParentPreference, "find", ParentPreference.find],
    [Subscription, "findOne", Subscription.findOne],
    [DeliveryLog, "countDocuments", DeliveryLog.countDocuments],
    [DeliveryLog, "insertMany", DeliveryLog.insertMany],
    [Announcement, "create", Announcement.create],
  ];
  let insertedLogs = [];
  User.find = () => ({
    select() { return this; },
    limit() { return this; },
    lean: async () => [{ _id: userId, name: "Riya", email: "riya@example.test", role: "student" }],
  });
  ParentPreference.find = () => leanQuery([]);
  Subscription.findOne = () => subscriptionQuery({
    planId: { quotas: { monthlySms: 5, monthlyWhatsapp: 5 }, isUnlimited: false },
  });
  DeliveryLog.countDocuments = async () => 0;
  DeliveryLog.insertMany = async (documents) => { insertedLogs = documents; return documents; };
  Announcement.create = async (document) => ({ _id: announcementId, ...document });
  restore(t, originals);

  const result = await queueAnnouncement({
    user: { id: userId, role: "admin", organizationId, branchId },
    academicYearId: objectId(),
    input: {
      title: "Term notice",
      body: "The school will reopen on {date}.",
      audience: { type: "all" },
      channels: [],
      scheduledAt: plannedDate.toISOString(),
    },
  });

  assert.equal(String(result.announcement.organizationId), String(organizationId));
  assert.equal(String(result.announcement.branchId), String(branchId));
  assert.equal(insertedLogs.length, 1);
  assert.equal(insertedLogs[0].channel, "inApp");
  assert.equal(insertedLogs[0].quotaAt.getTime(), plannedDate.getTime());
  assert.equal(insertedLogs[0].nextAttemptAt.getTime(), plannedDate.getTime());
});

test("automatic alerts respect email opt-out and enqueue each recipient only once", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const userId = objectId();
  const announcementId = objectId();
  const savedAnnouncements = new Map();
  const savedLogs = new Set();
  const alertSettings = new Map();
  const templates = new Map();
  const originals = [
    [CommunicationSettings, "findOne", CommunicationSettings.findOne],
    [CommunicationSettings, "deleteOne", CommunicationSettings.deleteOne],
    [CommunicationAlertSetting, "find", CommunicationAlertSetting.find],
    [CommunicationAlertSetting, "updateOne", CommunicationAlertSetting.updateOne],
    [CommunicationTemplate, "updateOne", CommunicationTemplate.updateOne],
    [CommunicationTemplate, "find", CommunicationTemplate.find],
    [ParentPreference, "find", ParentPreference.find],
    [Announcement, "findOne", Announcement.findOne],
    [Announcement, "create", Announcement.create],
    [DeliveryLog, "insertMany", DeliveryLog.insertMany],
  ];
  CommunicationSettings.findOne = () => leanQuery(null);
  CommunicationSettings.deleteOne = async () => ({ deletedCount: 0 });
  CommunicationAlertSetting.find = (filter) => leanQuery([...alertSettings.values()].filter((item) =>
    String(item.organizationId) === String(filter.organizationId) &&
    String(item.branchId) === String(filter.branchId)));
  CommunicationAlertSetting.updateOne = async (filter, update) => {
    const key = `${filter.organizationId}:${filter.branchId}:${filter.key}`;
    if (!alertSettings.has(key)) {
      alertSettings.set(key, { ...update.$setOnInsert, _id: objectId() });
    }
    return { upsertedCount: 1 };
  };
  CommunicationTemplate.updateOne = async (filter, update) => {
    const key = `${filter.organizationId}:${filter.branchId}:${filter.name}:${filter.channel}`;
    if (!templates.has(key)) templates.set(key, { ...update.$setOnInsert, _id: objectId() });
    return { upsertedCount: 0 };
  };
  CommunicationTemplate.find = () => ({
    sort() { return this; },
    lean: async () => [...templates.values()],
  });
  alertSettings.set(`${organizationId}:${branchId}:student_absent`, {
    organizationId,
    branchId,
    key: "student_absent",
    enabled: true,
    channels: ["inApp", "email"],
    body: "{studentName} was absent on {date}.",
  });
  ParentPreference.find = () => leanQuery([{
    userId,
    optedOutChannels: ["email"],
  }]);
  Announcement.findOne = async ({ alertKey }) => savedAnnouncements.get(alertKey) || null;
  Announcement.create = async (document) => {
    const announcement = { _id: announcementId, ...document };
    if (document.alertKey) savedAnnouncements.set(document.alertKey, announcement);
    return announcement;
  };
  DeliveryLog.insertMany = async (documents) => {
    const uniqueKeys = documents.map((item) => `${item.announcementId}:${item.recipientKey}:${item.channel}`);
    if (uniqueKeys.some((key) => savedLogs.has(key))) {
      const error = new Error("Duplicate delivery");
      error.code = 11000;
      throw error;
    }
    uniqueKeys.forEach((key) => savedLogs.add(key));
    return documents;
  };
  restore(t, originals);

  const input = {
    organizationId,
    branchId,
    key: "student_absent",
    alertKey: "student-absent:class-1:2026-12-07",
    recipients: [{
      userId,
      studentId: objectId(),
      recipientKey: `user:${userId}`,
      name: "Riya",
      email: "parent@example.test",
    }],
    variables: { date: "2026-12-07" },
  };
  const first = await queueAutomaticAlert(input);
  const second = await queueAutomaticAlert(input);

  assert.equal(first.queued, 1);
  assert.equal(second.queued, 0);
  assert.equal(savedLogs.size, 1);
  assert.equal([...savedLogs][0].endsWith(":inApp"), true);
});

test("communication quota blocks SMS above the organization's monthly plan limit", async (t) => {
  const originals = [
    [Subscription, "findOne", Subscription.findOne],
    [DeliveryLog, "countDocuments", DeliveryLog.countDocuments],
  ];
  Subscription.findOne = () => subscriptionQuery({
    planId: { quotas: { monthlySms: 1, monthlyWhatsapp: 2 }, isUnlimited: false },
  });
  DeliveryLog.countDocuments = async (filter) => filter.channel === "sms" ? 1 : 0;
  restore(t, originals);

  await assert.rejects(
    assertQuota({
      organizationId: objectId(),
      branchId: objectId(),
      recipients: [{ phone: "9876543210" }],
      channels: ["sms"],
    }),
    (error) => error.code === "COMMUNICATION_QUOTA_EXCEEDED" && /SMS quota exceeded/.test(error.message),
  );
});

test("teachers cannot preview or message a class outside their teaching scope", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  const teacherId = objectId();
  const ownClassId = objectId();
  const otherClassId = objectId();
  const originals = [
    [Class, "find", Class.find],
    [Class, "findOne", Class.findOne],
    [ClassSubject, "find", ClassSubject.find],
    [StudentEnrollment, "distinct", StudentEnrollment.distinct],
  ];
  let classLookupCalled = false;
  Class.find = () => ({
    select() { return this; },
    lean: async () => [{ _id: ownClassId, className: "6", section: "A" }],
  });
  Class.findOne = async () => { classLookupCalled = true; return null; };
  ClassSubject.find = () => ({
    populate() { return this; },
    lean: async () => [],
  });
  StudentEnrollment.distinct = async (_field, filter) => {
    assert.equal(String(filter.organizationId), String(organizationId));
    assert.equal(String(filter.branchId), String(branchId));
    assert.equal(String(filter.academicYearId), String(academicYearId));
    return [objectId()];
  };
  restore(t, originals);

  await assert.rejects(
    resolveAudience({
      user: { id: teacherId, role: "teacher", organizationId, branchId },
      academicYearId,
      audience: { type: "class", classId: String(otherClassId) },
    }),
    (error) => error.status === 403 && /teaching scope/.test(error.message),
  );
  assert.equal(classLookupCalled, false);
});

test("communication announcement queries are explicitly restricted to the active tenant branch", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const teacherId = objectId();
  const originals = [
    [Announcement, "find", Announcement.find],
    [Announcement, "countDocuments", Announcement.countDocuments],
  ];
  let findFilter;
  let countFilter;
  Announcement.find = (filter) => {
    findFilter = filter;
    return {
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      lean: async () => [],
    };
  };
  Announcement.countDocuments = async (filter) => { countFilter = filter; return 0; };
  restore(t, originals);
  const res = response();

  await listAnnouncements({
    user: { id: teacherId, role: "teacher", organizationId, branchId },
    query: {},
  }, res);

  for (const filter of [findFilter, countFilter]) {
    assert.equal(String(filter.organizationId), String(organizationId));
    assert.equal(String(filter.branchId), String(branchId));
    assert.equal(String(filter.createdBy), String(teacherId));
  }
  assert.equal(res.statusCode, 200);
});

test("delivery retries stop after three retries and retain unavailable-provider information", async () => {
  const failedLog = {
    attempts: 0,
    retryCount: 0,
    save: async () => {},
  };
  const providerError = new Error("temporary provider failure");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await processDeliveryLog(failedLog, { provider: async () => { throw providerError; } });
  }
  assert.equal(failedLog.attempts, 4);
  assert.equal(failedLog.retryCount, 3);
  assert.equal(failedLog.status, "failed");

  const mockLog = {
    channel: "email",
    recipientAddress: "family@example.test",
    title: "Update",
    content: "Message",
    attempts: 0,
    retryCount: 0,
    save: async () => {},
  };
  await processDeliveryLog(mockLog, {
    provider: async () => ({ provider: "mock", unavailable: true, reason: "Email provider is not configured" }),
  });
  assert.equal(mockLog.status, "delivered");
  assert.equal(mockLog.info, "Email provider is not configured");
  assert.equal(mockLog.error, "");
});
