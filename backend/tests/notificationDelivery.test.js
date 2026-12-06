const assert = require("node:assert/strict");
const test = require("node:test");
const Notification = require("../models/Notification");
const SchoolSettings = require("../models/SchoolSettings");
const UserNotification = require("../models/UserNotification");
const User = require("../models/User");
const controller = require("../controllers/notificationModuleController");

test("notification remains successful in-app when external providers are not configured", async (t) => {
  const originals = {
    userFind: User.find,
    settingsFindOne: SchoolSettings.findOne,
    notificationCreate: Notification.create,
    userNotificationInsertMany: UserNotification.insertMany,
    env: Object.fromEntries(["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM",
      "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_NUMBER"].map((key) => [key, process.env[key]])),
  };
  for (const key of Object.keys(originals.env)) delete process.env[key];
  User.find = () => ({
    select: async () => [{ _id: "222222222222222222222222", email: "teacher@example.test" }],
  });
  SchoolSettings.findOne = () => ({ lean: async () => ({ whatsappNotificationsEnabled: true }) });
  Notification.create = async (data) => ({ ...data, _id: "333333333333333333333333", save: async () => {} });
  UserNotification.insertMany = async (documents) =>
    documents.map((document) => ({ _id: "444444444444444444444444", ...document }));
  t.after(() => {
    User.find = originals.userFind;
    SchoolSettings.findOne = originals.settingsFindOne;
    Notification.create = originals.notificationCreate;
    UserNotification.insertMany = originals.userNotificationInsertMany;
    for (const [key, value] of Object.entries(originals.env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const response = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await controller.sendNotification({
    body: {
      title: "Test",
      message: "Notice",
      target: "teachers",
      channels: ["inApp", "email", "whatsapp"],
    },
    user: {
      id: "111111111111111111111111",
      role: "admin",
      organizationId: "555555555555555555555555",
    },
    app: { get: () => null },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.success, true);
  assert.match(response.body.message, /Delivered in-app/);
  assert.equal(response.body.data.deliverySummary.email.unavailable, 1);
  assert.equal(response.body.data.deliverySummary.whatsapp.unavailable, 1);
});
