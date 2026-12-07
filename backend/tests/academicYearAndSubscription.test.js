const assert = require("node:assert/strict");
const test = require("node:test");
const AcademicYear = require("../models/AcademicYear");
const Branch = require("../models/Branch");
const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const PlatformInvoice = require("../models/PlatformInvoice");
const PlatformSystemSettings = require("../models/PlatformSystemSettings");
const PlanChangeRequest = require("../models/PlanChangeRequest");
const DeliveryLog = require("../models/DeliveryLog");
const SchoolSettings = require("../models/SchoolSettings");
const Student = require("../models/Student");
const Subscription = require("../models/Subscription");
const Subject = require("../models/Subject");
const User = require("../models/User");
const { getMine } = require("../controllers/subscriptionController");
const { createClassSubject } = require("../controllers/classController");
const {
  dropGlobalAcademicYearIndexes,
  ensureOrganizationAcademicYearIndexes,
} = require("../migrations/academicYearIndexes");
const { currentSchoolAcademicYear } = require("../utils/schoolAcademicYear");

const captureResponse = () => {
  const result = { statusCode: 200, body: null };
  return {
    result,
    status(statusCode) { result.statusCode = statusCode; return this; },
    json(body) { result.body = body; return this; },
  };
};

test("school year defaults follow the April-to-March period", () => {
  assert.deepEqual(currentSchoolAcademicYear(new Date("2026-12-03T00:00:00.000Z")), {
    name: "2026-27",
    startDate: new Date("2026-04-01T00:00:00.000Z"),
    endDate: new Date("2027-03-31T23:59:59.999Z"),
  });
  assert.equal(currentSchoolAcademicYear(new Date("2026-03-31T00:00:00.000Z")).name, "2025-26");
});

test("academic year indexes are unique per organization rather than globally", () => {
  const uniqueIndexes = AcademicYear.schema.indexes().filter(([, options]) => options.unique);
  assert.ok(uniqueIndexes.some(([keys]) =>
    keys.organizationId === 1 && keys.name === 1 && Object.keys(keys).length === 2));
  assert.ok(!uniqueIndexes.some(([keys]) =>
    Object.keys(keys).length === 1 && keys.name === 1));
  assert.ok(uniqueIndexes.some(([keys]) =>
    keys.organizationId === 1 && keys.isCurrent === 1));
});

test("legacy global academic year indexes are dropped and scoped indexes are installed", async () => {
  const dropped = [];
  const created = [];
  const collection = {
    async indexes() {
      return [
        { name: "_id_", key: { _id: 1 }, unique: true },
        { name: "name_1", key: { name: 1 }, unique: true },
        { name: "one_current_academic_year_per_school", key: { isCurrent: 1 }, unique: true },
        { name: "unique_canonical_academic_year_per_organization", key: { organizationId: 1, name: 1 }, unique: true },
      ];
    },
    async dropIndex(name) { dropped.push(name); },
    async createIndex(keys, options) { created.push({ keys, options }); },
  };
  await dropGlobalAcademicYearIndexes(collection);
  await ensureOrganizationAcademicYearIndexes(collection);
  assert.deepEqual(dropped, ["name_1", "one_current_academic_year_per_school"]);
  assert.deepEqual(created.map((item) => item.keys), [
    { organizationId: 1, name: 1 },
    { organizationId: 1, isCurrent: 1 },
  ]);
});

test("My Subscription returns an empty state for organizations with no subscription", async (t) => {
  const originalFindOne = Subscription.findOne;
  const originalCountDocuments = Branch.countDocuments;
  Subscription.findOne = () => ({
    sort() { return this; },
    populate() { return this; },
    lean: async () => null,
  });
  Branch.countDocuments = () => { throw new Error("usage query should not run"); };
  t.after(() => {
    Subscription.findOne = originalFindOne;
    Branch.countDocuments = originalCountDocuments;
  });
  const response = captureResponse();

  await getMine({ user: { organizationId: "507f1f77bcf86cd799439011" } }, response);

  assert.equal(response.result.body.success, true);
  assert.equal(response.result.body.data, null);
  assert.match(response.result.body.message, /No subscription is configured/);
});

test("My Subscription tolerates a subscription with no plan or status", async (t) => {
  const originals = {
    subscriptionFindOne: Subscription.findOne,
    branchCount: Branch.countDocuments,
    branchAggregate: Branch.aggregate,
    studentCount: Student.countDocuments,
    studentAggregate: Student.aggregate,
    userCount: User.countDocuments,
    userAggregate: User.aggregate,
    settingsAggregate: SchoolSettings.aggregate,
    invoicesFind: PlatformInvoice.find,
    settingsFindOne: PlatformSystemSettings.findOne,
    planChangeFindOne: PlanChangeRequest.findOne,
    deliveryLogCount: DeliveryLog.countDocuments,
  };
  Subscription.findOne = () => ({
    sort() { return this; },
    populate() { return this; },
    lean: async () => ({ _id: "subscription-1", planId: null, status: null }),
  });
  Branch.countDocuments = async () => 1;
  Branch.aggregate = async () => [{ bytes: 11 }];
  Student.countDocuments = async () => 2;
  Student.aggregate = async () => [{ bytes: 13 }];
  User.countDocuments = async () => 3;
  User.aggregate = async () => [{ bytes: 17 }];
  SchoolSettings.aggregate = async () => [{ bytes: 19 }];
  PlatformInvoice.find = () => ({ sort() { return this; }, lean: async () => [] });
  PlatformSystemSettings.findOne = () => ({
    select() { return this; },
    lean: async () => null,
  });
  PlanChangeRequest.findOne = () => ({
    sort() { return this; },
    populate() { return this; },
    lean: async () => ({ _id: "request-1", status: "pending" }),
  });
  DeliveryLog.countDocuments = async () => 0;
  t.after(() => {
    Subscription.findOne = originals.subscriptionFindOne;
    Branch.countDocuments = originals.branchCount;
    Branch.aggregate = originals.branchAggregate;
    Student.countDocuments = originals.studentCount;
    Student.aggregate = originals.studentAggregate;
    User.countDocuments = originals.userCount;
    User.aggregate = originals.userAggregate;
    SchoolSettings.aggregate = originals.settingsAggregate;
    PlatformInvoice.find = originals.invoicesFind;
    PlatformSystemSettings.findOne = originals.settingsFindOne;
    PlanChangeRequest.findOne = originals.planChangeFindOne;
    DeliveryLog.countDocuments = originals.deliveryLogCount;
  });
  const response = captureResponse();

  await getMine({ user: { organizationId: "507f1f77bcf86cd799439011" } }, response);

  assert.equal(response.result.body.success, true);
  assert.equal(response.result.body.data.status, "incomplete");
  assert.equal(response.result.body.data.planId, null);
  assert.equal(response.result.body.data.usage.storageBytes, 60);
  assert.equal(response.result.body.data.planChangeRequest.status, "pending");
});

test("class subject mappings carry the active organization, branch, year, class, subject, and teacher", async (t) => {
  const originals = {
    classFindById: Class.findById,
    subjectFindById: Subject.findById,
    userFindOne: User.findOne,
    yearFindOne: AcademicYear.findOne,
    classSubjectCreate: ClassSubject.create,
  };
  let created;
  Class.findById = async () => ({ _id: "class-1", section: "A" });
  Subject.findById = async () => ({ _id: "subject-1" });
  User.findOne = async (filter) => {
    assert.equal(filter.role, "teacher");
    assert.equal(filter["teacherProfile.subjectIds"], undefined);
    return { _id: "teacher-1" };
  };
  AcademicYear.findOne = async () => ({ _id: "year-1" });
  ClassSubject.create = async (record) => {
    created = record;
    return { ...record, populate: async () => undefined };
  };
  t.after(() => {
    Class.findById = originals.classFindById;
    Subject.findById = originals.subjectFindById;
    User.findOne = originals.userFindOne;
    AcademicYear.findOne = originals.yearFindOne;
    ClassSubject.create = originals.classSubjectCreate;
  });
  const response = captureResponse();

  await createClassSubject({
    params: { id: "class-1" },
    body: { subjectId: "subject-1", teacherId: "teacher-1", periodsPerWeek: 4 },
    user: {
      organizationId: "org-1",
      branchId: "branch-1",
    },
    academicYear: { _id: "year-1" },
  }, response);

  assert.equal(response.result.statusCode, 201);
  assert.equal(created.organizationId, "org-1");
  assert.equal(created.branchId, "branch-1");
  assert.equal(created.academicYearId, "year-1");
  assert.equal(created.classId, "class-1");
  assert.equal(created.sectionId, "A");
  assert.equal(created.subjectId, "subject-1");
  assert.equal(created.teacherId, "teacher-1");
  assert.equal(created.periodsPerWeek, 4);
});
