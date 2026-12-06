const assert = require("node:assert/strict");
const test = require("node:test");
const AcademicYear = require("../models/AcademicYear");
const Class = require("../models/Class");
const PromotionHistory = require("../models/PromotionHistory");
const PromotionRun = require("../models/PromotionRun");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const { createAcademicYear } = require("../controllers/academicYearController");
const { runPromotion } = require("../controllers/academicYearController");
const { saveStudentEnrollment } = require("../controllers/studentController");
const { runAutoEnrollmentRepair } = require("../services/autoEnrollmentRepair");

const captureResponse = () => {
  const result = { statusCode: 200, body: null };
  return {
    result,
    status(statusCode) { result.statusCode = statusCode; return this; },
    json(body) { result.body = body; return this; },
  };
};

test("creating an academic year does not create student enrollments", async (t) => {
  const originalExists = AcademicYear.exists;
  const originalCreate = AcademicYear.create;
  const originalEnrollmentUpdate = StudentEnrollment.findOneAndUpdate;
  let enrollmentWrites = 0;
  AcademicYear.exists = async () => false;
  AcademicYear.create = async (year) => year;
  StudentEnrollment.findOneAndUpdate = async () => { enrollmentWrites += 1; };
  t.after(() => {
    AcademicYear.exists = originalExists;
    AcademicYear.create = originalCreate;
    StudentEnrollment.findOneAndUpdate = originalEnrollmentUpdate;
  });
  const response = captureResponse();

  await createAcademicYear({
    body: {
      name: "2027-28",
      startDate: "2027-04-01",
      endDate: "2028-03-31",
      status: "upcoming",
    },
    user: { organizationId: "507f1f77bcf86cd799439011" },
  }, response);

  assert.equal(response.result.statusCode, 201);
  assert.equal(enrollmentWrites, 0);
});

test("admission creates a sourced enrollment but profile edits never upsert one", async (t) => {
  const original = StudentEnrollment.findOneAndUpdate;
  const writes = [];
  StudentEnrollment.findOneAndUpdate = async (...args) => { writes.push(args); };
  t.after(() => { StudentEnrollment.findOneAndUpdate = original; });
  const student = { _id: "student-1", classId: "class-1", rollNumber: "1", status: "active" };
  const year = { _id: "year-1" };

  await saveStudentEnrollment(student, year, "branch-1");
  await saveStudentEnrollment(student, year, "branch-1", { createIfMissing: false });

  assert.equal(writes[0][2].upsert, true);
  assert.equal(writes[0][1].$setOnInsert.origin, "admission");
  assert.equal(writes[1][2].upsert, false);
  assert.equal(writes[1][1].$setOnInsert.origin, undefined);
});

test("promotion conflicts report the student's name and preserve their existing enrollment", async (t) => {
  const ids = {
    organization: "507f1f77bcf86cd799439011",
    fromYear: "507f1f77bcf86cd799439012",
    toYear: "507f1f77bcf86cd799439013",
    fromClass: "507f1f77bcf86cd799439014",
    toClass: "507f1f77bcf86cd799439015",
    student: "507f1f77bcf86cd799439016",
    branch: "507f1f77bcf86cd799439017",
  };
  const fromYear = { _id: ids.fromYear, organizationId: ids.organization, status: "active" };
  const toYear = { _id: ids.toYear, organizationId: ids.organization, status: "upcoming" };
  const fromClass = { _id: ids.fromClass, className: "Grade 1", section: "A" };
  const toClass = { _id: ids.toClass, className: "Grade 2", section: "A" };
  const enrollment = {
    _id: "enrollment-source",
    studentId: ids.student,
    rollNumber: "1",
    status: "enrolled",
    save: async () => {},
  };
  const student = {
    _id: ids.student,
    userId: { _id: "user-1", name: "Avery Student" },
    save: async () => {},
  };
  const destinationEnrollment = {
    classId: ids.fromClass,
    status: "enrolled",
    origin: "admission",
  };
  const run = { _id: "run-1", save: async () => {} };
  const originals = {
    yearFindOne: AcademicYear.findOne,
    classFindById: Class.findById,
    enrollmentFind: StudentEnrollment.find,
    enrollmentFindOne: StudentEnrollment.findOne,
    studentFind: Student.find,
    historyFindOne: PromotionHistory.findOne,
    runCreate: PromotionRun.create,
    userUpdateOne: User.updateOne,
  };
  AcademicYear.findOne = (filter) => Promise.resolve(
    String(filter._id) === ids.fromYear ? fromYear : toYear,
  );
  Class.findById = async (id) => String(id) === ids.fromClass ? fromClass : toClass;
  StudentEnrollment.find = async () => [enrollment];
  StudentEnrollment.findOne = async () => destinationEnrollment;
  Student.find = () => ({ populate: async () => [student] });
  PromotionHistory.findOne = () => ({ lean: async () => null });
  PromotionRun.create = async () => run;
  User.updateOne = async () => {};
  t.after(() => {
    AcademicYear.findOne = originals.yearFindOne;
    Class.findById = originals.classFindById;
    StudentEnrollment.find = originals.enrollmentFind;
    StudentEnrollment.findOne = originals.enrollmentFindOne;
    Student.find = originals.studentFind;
    PromotionHistory.findOne = originals.historyFindOne;
    PromotionRun.create = originals.runCreate;
    User.updateOne = originals.userUpdateOne;
  });
  const response = captureResponse();

  await runPromotion({
    body: {
      fromYearId: ids.fromYear,
      fromClassId: ids.fromClass,
      toYearId: ids.toYear,
      toClassId: ids.toClass,
      decisions: [{ studentId: ids.student, action: "promote" }],
    },
    user: {
      id: "507f1f77bcf86cd799439018",
      organizationId: ids.organization,
      branchId: ids.branch,
    },
  }, response);

  assert.equal(response.result.statusCode, 200);
  assert.equal(response.result.body.data.failed[0].studentName, "Avery Student");
  assert.match(response.result.body.data.failed[0].message, /conflicting destination-year enrollment/);
  assert.equal(response.result.body.data.selectedCounts.promote, 1);
  assert.equal(enrollment.status, "enrolled");
});

const fakeRepairModels = ({ linkedModel = "", legacy = false } = {}) => {
  let deletions = 0;
  const enrollment = {
    _id: "enrollment-1",
    studentId: "student-1",
    academicYearId: "year-1",
    classId: "class-1",
    status: "enrolled",
    ...(legacy ? {} : { origin: "migration_backfill" }),
  };
  const student = {
    _id: "student-1",
    userId: { name: "Maya Singh" },
    status: "active",
    classId: "class-1",
  };
  const academicYear = {
    _id: "year-1",
    name: "2027-28",
    organizationId: "org-1",
    startDate: new Date("2027-04-01T00:00:00.000Z"),
  };
  const query = (value) => ({
    populate() { return this; },
    sort() { return this; },
    lean: async () => value,
  });
  const models = {
    StudentEnrollment: {
      find: () => query([enrollment]),
      findOne: () => query(legacy ? {
        _id: "previous-enrollment",
        studentId: "student-1",
        classId: "class-1",
        status: "enrolled",
      } : null),
      findById: () => query(enrollment),
      deleteOne: async () => { deletions += 1; return { deletedCount: 1 }; },
    },
    Student: {
      findById: () => query(student),
    },
    AcademicYear: {
      findById: () => query(academicYear),
      findOne: () => ({
        sort() { return this; },
        lean: async () => legacy ? { _id: "year-previous" } : null,
      }),
    },
    PromotionHistory: { exists: async () => linkedModel === "PromotionHistory" },
    Attendance: { exists: async () => linkedModel === "Attendance" },
    Fee: { exists: async () => linkedModel === "Fee" },
    Mark: { exists: async () => linkedModel === "Mark" },
    ExamResult: { exists: async () => linkedModel === "ExamResult" },
  };
  return { models, get deletions() { return deletions; } };
};

test("auto-enrollment repair defaults to dry-run and names the candidate", async () => {
  const fixture = fakeRepairModels();
  const messages = [];
  const result = await runAutoEnrollmentRepair({
    models: fixture.models,
    log: (message) => messages.push(message),
  });

  assert.equal(result.candidates.length, 1);
  assert.equal(result.deletedCount, 0);
  assert.equal(fixture.deletions, 0);
  assert.ok(messages.some((message) => message.includes("Maya Singh · 2027-28")));
  assert.ok(messages.some((message) => message.includes("DRY RUN")));
});

test("auto-enrollment repair removes eligible records only with explicit apply", async () => {
  const fixture = fakeRepairModels();
  const result = await runAutoEnrollmentRepair({ models: fixture.models, apply: true, log() {} });

  assert.equal(result.deletedCount, 1);
  assert.equal(fixture.deletions, 1);
});

for (const linkedModel of ["PromotionHistory", "Attendance", "Fee", "Mark", "ExamResult"]) {
  test(`auto-enrollment repair preserves records linked to ${linkedModel}`, async () => {
    const fixture = fakeRepairModels({ linkedModel });
    const result = await runAutoEnrollmentRepair({ models: fixture.models, apply: true, log() {} });

    assert.equal(result.candidates.length, 0);
    assert.equal(fixture.deletions, 0);
  });
}

test("auto-enrollment repair identifies legacy untagged backfills by prior-year signature", async () => {
  const fixture = fakeRepairModels({ legacy: true });
  const result = await runAutoEnrollmentRepair({ models: fixture.models, log() {} });

  assert.equal(result.candidates.length, 1);
  assert.match(result.candidates[0].reason, /Legacy backfill signature/);
});
