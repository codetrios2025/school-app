const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");

require("../plugins/registerTenantPlugin");

const Fee = require("../models/Fee");
const Notification = require("../models/Notification");
const UserNotification = require("../models/UserNotification");
const ParentStudentLink = require("../models/ParentStudentLink");
const Student = require("../models/Student");
const User = require("../models/User");
const feeController = require("../controllers/feeController");
const { getFeeDueSummary } = require("../controllers/portalController");

const objectId = () => new mongoose.Types.ObjectId();
const queryResult = (value) => ({
  select() { return this; },
  lean: async () => value,
});

const setupReminderStubs = (t, fee, { onCount = () => {} } = {}) => {
  const studentUserId = objectId();
  const parentUserId = objectId();
  const student = {
    _id: fee.studentId,
    userId: studentUserId,
    parentEmail: "parent@example.test",
  };
  let createdNotifications;
  const originals = [
    [Fee, "findOne", Fee.findOne],
    [Fee, "countDocuments", Fee.countDocuments],
    [Fee, "find", Fee.find],
    [Notification, "create", Notification.create],
    [UserNotification, "insertMany", UserNotification.insertMany],
    [Student, "find", Student.find],
    [ParentStudentLink, "find", ParentStudentLink.find],
    [User, "find", User.find],
  ];
  Fee.findOne = async () => fee;
  Fee.countDocuments = async (filter) => {
    onCount(filter);
    return 1;
  };
  Fee.find = () => ({
    sort() { return this; },
    lean: async () => [fee],
  });
  Student.find = () => queryResult([student]);
  ParentStudentLink.find = () => queryResult([{
    studentId: fee.studentId,
    parentUserId,
  }]);
  User.find = () => queryResult([{ _id: parentUserId, email: "parent@example.test" }]);
  Notification.create = async (documents) => {
    createdNotifications = documents.map((document) => ({ _id: objectId(), ...document }));
    return createdNotifications;
  };
  UserNotification.insertMany = async (documents) =>
    documents.map((document) => ({ _id: objectId(), isRead: false, ...document }));
  t.after(() => originals.forEach(([model, method, implementation]) => { model[method] = implementation; }));
  return {
    studentUserId,
    parentUserId,
    getNotifications: () => createdNotifications,
  };
};

const responseCapture = () => {
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  return response;
};

test("single fee reminder reaches the student and linked parent in-app", async (t) => {
  const studentId = objectId();
  const fee = {
    _id: objectId(),
    studentId,
    title: "Term 1 tuition",
    amount: 1250,
    currency: "INR",
    dueDate: new Date("2099-05-01T00:00:00.000Z"),
    payments: [],
  };
  const { studentUserId, parentUserId, getNotifications } = setupReminderStubs(t, fee);
  const response = responseCapture();

  await feeController.sendFeeReminder({
    params: { id: String(fee._id) },
    academicYear: { _id: objectId() },
    user: {
      id: String(objectId()),
      organizationId: String(objectId()),
      branchId: String(objectId()),
    },
    app: { get: () => null },
  }, response);

  assert.equal(response.statusCode, undefined);
  assert.equal(response.body.success, true);
  assert.equal(response.body.data.sent, 1);
  assert.deepEqual(
    new Set(getNotifications()[0].recipients.map(String)),
    new Set([String(studentUserId), String(parentUserId)]),
  );
  assert.deepEqual(getNotifications()[0].channels, ["inApp"]);
  assert.match(getNotifications()[0].message, /1250\.00/);
  assert.match(getNotifications()[0].message, /Due date:/);
});

test("bulk fee reminders apply the selected year and filtered status", async (t) => {
  const studentId = objectId();
  const academicYearId = objectId();
  const fee = {
    _id: objectId(),
    studentId,
    title: "Overdue tuition",
    amount: 900,
    currency: "INR",
    dueDate: new Date("2000-05-01T00:00:00.000Z"),
    payments: [],
  };
  let countFilter;
  const { getNotifications } = setupReminderStubs(t, fee, {
    onCount: (filter) => { countFilter = filter; },
  });
  const response = responseCapture();

  await feeController.sendBulkFeeReminders({
    body: { status: "overdue" },
    academicYear: { _id: academicYearId },
    user: {
      id: String(objectId()),
      organizationId: String(objectId()),
      branchId: String(objectId()),
    },
    app: { get: () => null },
  }, response);

  assert.equal(response.body.success, true);
  assert.equal(response.body.data.sent, 1);
  assert.equal(String(countFilter.academicYearId), String(academicYearId));
  assert.ok(countFilter.dueDate.$lt instanceof Date);
  assert.equal(getNotifications().length, 1);
});

test("portal fee summary includes the next outstanding due date", () => {
  const firstDue = new Date("2026-04-15T00:00:00.000Z");
  assert.deepEqual(getFeeDueSummary([
    { balance: 0, dueDate: new Date("2026-04-01T00:00:00.000Z") },
    { balance: 150, dueDate: firstDue },
    { balance: 200, dueDate: new Date("2026-05-01T00:00:00.000Z") },
  ]), {
    feeDue: 350,
    feeDueDate: firstDue,
  });
});
