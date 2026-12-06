const assert = require("node:assert/strict");
const test = require("node:test");
const Fee = require("../models/Fee");
const FeeConcession = require("../models/FeeConcession");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const ParentStudentLink = require("../models/ParentStudentLink");
const { createFee } = require("../controllers/feeController");
const { createConcession } = require("../controllers/feeConcessionController");
const { calculateFeeAmounts, selectFeeConcession } = require("../services/feeConcessions");

const responseCapture = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("fee head discount overrides total concession and invoice stores gross, discount, and net", async (t) => {
  const originals = [
    [Student, "findById", Student.findById],
    [StudentEnrollment, "exists", StudentEnrollment.exists],
    [FeeConcession, "find", FeeConcession.find],
    [Fee, "create", Fee.create],
    [Fee, "findById", Fee.findById],
    [ParentStudentLink, "find", ParentStudentLink.find],
  ];
  const studentId = "65a000000000000000000004";
  const yearId = "65a000000000000000000006";
  const branchId = "65a000000000000000000002";
  const percentConcession = { _id: "65a000000000000000000007", feeHead: "Tuition", discountType: "percent", value: 12.5 };
  const totalConcession = { _id: "65a000000000000000000008", feeHead: "", discountType: "fixed", value: 100 };
  let concessionFilter;
  let created;
  Student.findById = () => ({ select: async () => ({ _id: studentId }) });
  ParentStudentLink.find = () => ({ distinct: async () => [] });
  StudentEnrollment.exists = async (filter) => filter.academicYearId === yearId;
  FeeConcession.find = (filter) => {
    concessionFilter = filter;
    return {
      sort() { return this; },
      lean: async () => [totalConcession, percentConcession],
    };
  };
  Fee.create = async (document) => {
    created = document;
    return { _id: "65a000000000000000000009" };
  };
  Fee.findById = () => ({
    populate: async () => ({ ...created, _id: "65a000000000000000000009", payments: [] }),
  });
  t.after(() => originals.forEach(([model, method, implementation]) => {
    model[method] = implementation;
  }));

  const response = responseCapture();
  await createFee({
    body: {
      studentId,
      classId: "65a000000000000000000005",
      title: "Tuition",
      amount: 800,
      dueDate: "2027-01-15",
    },
    academicYear: { _id: yearId, name: "2026-27" },
    user: { id: "65a000000000000000000010", branchId },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.deepEqual(concessionFilter, { studentId, academicYearId: yearId, isActive: true });
  assert.equal(String(created.concessionId), percentConcession._id);
  assert.equal(created.grossAmount, 800);
  assert.equal(created.concessionAmount, 100);
  assert.equal(created.amount, 700);
  assert.equal(response.body.data.grossAmount, 800);
  assert.equal(response.body.data.concessionAmount, 100);
});

test("concession creation validates enrollment and records the approving user", async (t) => {
  const originalExists = StudentEnrollment.exists;
  const originalCreate = FeeConcession.create;
  let created;
  StudentEnrollment.exists = async () => true;
  FeeConcession.create = async (document) => {
    created = document;
    return document;
  };
  t.after(() => {
    StudentEnrollment.exists = originalExists;
    FeeConcession.create = originalCreate;
  });
  const response = responseCapture();
  await createConcession({
    body: {
      studentId: "65a000000000000000000004",
      feeHead: "",
      discountType: "fixed",
      value: "250",
      reason: "Sibling discount",
    },
    academicYear: { _id: "65a000000000000000000006" },
    user: { id: "65a000000000000000000010", branchId: "65a000000000000000000002" },
  }, response);

  assert.equal(response.statusCode, 201);
  assert.equal(created.reason, "Sibling discount");
  assert.equal(created.value, 250);
  assert.equal(created.approvedBy, "65a000000000000000000010");
  assert.deepEqual(calculateFeeAmounts(120, { discountType: "fixed", value: 250 }), {
    grossAmount: 120,
    concessionAmount: 120,
    amount: 0,
  });
  assert.equal(selectFeeConcession([
    { feeHead: "", discountType: "fixed", value: 10 },
    { feeHead: "Tuition", discountType: "percent", value: 5 },
  ], "Tuition").value, 5);
});
