const assert = require("node:assert/strict");
const test = require("node:test");
const Fee = require("../models/Fee");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const FeeConcession = require("../models/FeeConcession");
const ParentStudentLink = require("../models/ParentStudentLink");
const User = require("../models/User");
const { createFee } = require("../controllers/feeController");

const activeBranchId = "65a000000000000000000002";
const academicYearBranchId = "65a000000000000000000003";

test("fee creation persists the active branch instead of the academic year's legacy branch", async (t) => {
  const originalStudentFindById = Student.findById;
  const originalFeeCreate = Fee.create;
  const originalFeeFindById = Fee.findById;
  const originalEnrollmentExists = StudentEnrollment.exists;
  const originalConcessionFind = FeeConcession.find;
  const originalParentLinkFind = ParentStudentLink.find;
  let createdFee;

  Student.findById = () => ({ select: async () => ({ _id: "65a000000000000000000004" }) });
  ParentStudentLink.find = () => ({ distinct: async () => [] });
  StudentEnrollment.exists = async () => true;
  FeeConcession.find = () => ({
    sort() { return this; },
    lean: async () => [],
  });
  Fee.create = async (data) => {
    createdFee = data;
    return { _id: "65a000000000000000000005" };
  };
  Fee.findById = () => ({
    populate: async () => ({
      _id: "65a000000000000000000005",
      title: "Tuition",
      amount: 100,
      dueDate: "2027-01-15",
      payments: [],
    }),
  });
  t.after(() => {
    Student.findById = originalStudentFindById;
    Fee.create = originalFeeCreate;
    Fee.findById = originalFeeFindById;
    StudentEnrollment.exists = originalEnrollmentExists;
    FeeConcession.find = originalConcessionFind;
    ParentStudentLink.find = originalParentLinkFind;
  });

  const response = {
    statusCode: null,
    body: null,
    status(statusCode) { this.statusCode = statusCode; return this; },
    json(body) { this.body = body; return this; },
  };
  await createFee(
    {
      body: {
        studentId: "65a000000000000000000004",
        title: "Tuition",
        academicYear: "2026-27",
        amount: 100,
        dueDate: "2027-01-15",
      },
      academicYear: {
        _id: "65a000000000000000000006",
        name: "2026-27",
        schoolId: academicYearBranchId,
      },
      user: { branchId: activeBranchId, schoolId: academicYearBranchId },
    },
    response,
  );

  assert.equal(response.statusCode, 201);
  assert.equal(String(createdFee.schoolId), activeBranchId);
});

test("fee student search is restricted to the selected class section and active year enrollment", async (t) => {
  const StudentEnrollment = require("../models/StudentEnrollment");
  const Class = require("../models/Class");
  const User = require("../models/User");
  const studentId = "65a000000000000000000004";
  const classId = "65a000000000000000000005";
  const academicYearId = "65a000000000000000000006";
  const originals = [
    [StudentEnrollment, "find", StudentEnrollment.find],
    [Class, "findById", Class.findById],
    [Student, "find", Student.find],
    [User, "find", User.find],
  ];
  let enrollmentFilter;
  let studentFilter;
  StudentEnrollment.find = (filter) => {
    enrollmentFilter = filter;
    return { distinct: async () => [studentId] };
  };
  Class.findById = () => ({ select: async () => ({ _id: classId }) });
  User.find = (filter) => {
    assert.match(filter.$or[0].name.$regex, /Mia/);
    return { distinct: async () => ["65a000000000000000000007"] };
  };
  Student.find = (filter) => {
    studentFilter = filter;
    return {
      populate() { return this; },
      sort() { return this; },
      limit() { return this; },
      lean: async () => [{
        _id: studentId,
        userId: { name: "Mia Student" },
        rollNumber: "12",
      }],
    };
  };
  t.after(() => originals.forEach(([model, method, implementation]) => {
    model[method] = implementation;
  }));

  const { getFeeStudents } = require("../controllers/feeController");
  const response = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await getFeeStudents({
    query: { classId, search: "Mia", limit: "25" },
    academicYear: { _id: academicYearId },
    user: { branchId: activeBranchId, organizationId: "65a000000000000000000008" },
  }, response);

  assert.equal(response.statusCode, null);
  assert.deepEqual(enrollmentFilter, {
    academicYearId,
    status: { $in: ["enrolled", "repeated"] },
    classId,
  });
  assert.deepEqual(studentFilter._id, { $in: [studentId] });
  assert.equal(studentFilter.status, "active");
  assert.equal(response.body.data[0].userId.name, "Mia Student");
});
