const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");

require("../plugins/registerTenantPlugin");

const UserNotification = require("../models/UserNotification");
const ParentStudentLink = require("../models/ParentStudentLink");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const {
  createUserNotifications,
  getClassPortalRecipientIds,
} = require("../services/userNotifications");
const controller = require("../controllers/userNotificationController");

const objectId = () => new mongoose.Types.ObjectId();
const captureResponse = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});
const restore = (t, originals) => t.after(() => originals.forEach(
  ([model, method, implementation]) => { model[method] = implementation; },
));

test("per-recipient notifications are stored and emitted separately", async (t) => {
  const firstUserId = objectId();
  const secondUserId = objectId();
  const records = [];
  const emitted = [];
  const original = UserNotification.insertMany;
  UserNotification.insertMany = async (documents) => documents.map((document) => {
    const record = { _id: objectId(), createdAt: new Date(), isRead: false, ...document };
    records.push(record);
    return record;
  });
  restore(t, [[UserNotification, "insertMany", original]]);

  const created = await createUserNotifications({
    recipientIds: [firstUserId, secondUserId, firstUserId, null],
    category: "assignment",
    title: "New classwork",
    message: "Complete the worksheet.",
    organizationId: objectId(),
    branchId: objectId(),
    io: {
      to(userId) {
        return { emit: (event, payload) => emitted.push({ userId, event, payload }) };
      },
    },
  });

  assert.equal(created.length, 2);
  assert.deepEqual(new Set(records.map((record) => String(record.userId))), new Set([
    String(firstUserId),
    String(secondUserId),
  ]));
  assert.ok(records.every((record) => record.recipientType === "tenant" && record.isRead === false));
  assert.equal(emitted.length, 2);
  assert.ok(emitted.every((item) => item.event === "new_notification"));
});

test("tenant notifications require organization scope", async () => {
  await assert.rejects(
    () => createUserNotifications({
      recipientIds: [objectId()],
      category: "system",
      title: "Notice",
      message: "Message",
    }),
    /require an organization/,
  );
});

test("class announcements include only active enrolled students and their linked parents", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  const classId = objectId();
  const studentId = objectId();
  const studentUserId = objectId();
  const linkedParentId = objectId();
  const emailParentId = objectId();
  const originals = [
    [StudentEnrollment, "find", StudentEnrollment.find],
    [Student, "find", Student.find],
    [ParentStudentLink, "find", ParentStudentLink.find],
    [User, "find", User.find],
  ];
  restore(t, originals);
  let enrollmentFilter;
  let studentFilter;
  StudentEnrollment.find = (filter) => {
    enrollmentFilter = filter;
    return { select() { return this; }, lean: async () => [{ studentId }] };
  };
  Student.find = (filter) => {
    studentFilter = filter;
    return {
      select() { return this; },
      lean: async () => [{ _id: studentId, userId: studentUserId, parentEmail: "parent@example.test" }],
    };
  };
  ParentStudentLink.find = (filter) => {
    assert.deepEqual(filter.studentId.$in, [String(studentId)]);
    return { select() { return this; }, lean: async () => [{ parentUserId: linkedParentId }] };
  };
  User.find = (filter) => {
    assert.equal(filter.organizationId, organizationId);
    return { select() { return this; }, lean: async () => [{ _id: emailParentId }] };
  };

  const recipients = await getClassPortalRecipientIds({
    organizationId,
    branchId,
    academicYearId,
    classId,
  });

  assert.equal(enrollmentFilter.organizationId, organizationId);
  assert.equal(enrollmentFilter.branchId, branchId);
  assert.equal(enrollmentFilter.academicYearId, academicYearId);
  assert.equal(enrollmentFilter.classId, classId);
  assert.deepEqual(studentFilter._id.$in, [String(studentId)]);
  assert.deepEqual(new Set(recipients), new Set([
    String(studentUserId),
    String(linkedParentId),
    String(emailParentId),
  ]));
});

test("notification inbox is authenticated by recipient identity for tenant and platform users", async (t) => {
  const firstNotification = { _id: objectId(), title: "For this user", isRead: false };
  const originals = [
    [UserNotification, "find", UserNotification.find],
    [UserNotification, "countDocuments", UserNotification.countDocuments],
  ];
  restore(t, originals);
  const filters = [];
  UserNotification.find = (filter) => {
    filters.push(filter);
    return {
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      lean: async () => [firstNotification],
    };
  };
  UserNotification.countDocuments = async (filter) => {
    filters.push(filter);
    return filter.isRead === false ? 1 : 1;
  };

  const tenantResponse = captureResponse();
  await controller.getMyUserNotifications({
    user: { id: "tenant-user", userType: "tenant", organizationId: "tenant-org" },
    query: {},
  }, tenantResponse);
  assert.equal(tenantResponse.body.data[0], firstNotification);
  assert.equal(tenantResponse.body.unreadCount, 1);
  assert.ok(filters.slice(0, 3).every((filter) =>
    filter.userId === "tenant-user" &&
    filter.recipientType === "tenant" &&
    filter.organizationId === "tenant-org"));

  filters.length = 0;
  const platformResponse = captureResponse();
  await controller.getMyUserNotifications({
    user: { id: "platform-user", userType: "platform" },
    query: {},
  }, platformResponse);
  assert.ok(filters.slice(0, 3).every((filter) =>
    filter.userId === "platform-user" &&
    filter.recipientType === "platform" &&
    filter.organizationId === null));
});
