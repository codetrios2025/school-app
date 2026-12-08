const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../plugins/registerTenantPlugin");

const IDCardRecord = require("../models/IDCardRecord");
const Fee = require("../models/Fee");
const Student = require("../models/Student");
const User = require("../models/User");
const controller = require("../controllers/idCardController");
const { authorize } = require("../middleware/authMiddleware");

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("card records are restricted to the active tenant, branch, and academic year", async () => {
  const originalFind = IDCardRecord.find;
  const tenantRecords = [
    { _id: "card-own", organizationId: "org-one", branchId: "branch-one", academicYearId: "year-one" },
    { _id: "card-other-tenant", organizationId: "org-two", branchId: "branch-two", academicYearId: "year-two" },
    { _id: "card-other-branch", organizationId: "org-one", branchId: "branch-two", academicYearId: "year-one" },
  ];
  let query;
  IDCardRecord.find = (filter) => {
    query = filter;
    const records = tenantRecords.filter((record) =>
      record.organizationId === filter.organizationId &&
      record.branchId === filter.branchId &&
      record.academicYearId === filter.academicYearId);
    return {
      select() {
        return this;
      },
      sort() {
        return this;
      },
      lean: async () => records,
    };
  };
  try {
    const res = response();
    await controller.listRecords({
      user: { organizationId: "org-one", branchId: "branch-one" },
      academicYear: { _id: "year-one" },
      query: {},
    }, res);
    assert.deepEqual(query, {
      organizationId: "org-one",
      branchId: "branch-one",
      academicYearId: "year-one",
    });
    assert.deepEqual(res.body.data.map((record) => record._id), ["card-own"]);
  } finally {
    IDCardRecord.find = originalFind;
  }
});

test("student portal ID cards are restricted to that student's scoped records", async () => {
  const originalStudentFindOne = Student.findOne;
  const originalRecordFind = IDCardRecord.find;
  let studentFilter;
  let recordFilter;
  Student.findOne = (filter) => {
    studentFilter = filter;
    return { select() { return this; }, lean: async () => ({ _id: "student-one" }) };
  };
  IDCardRecord.find = (filter) => {
    recordFilter = filter;
    return {
      sort() { return this; },
      lean: async () => [{
        _id: "card-one",
        cardNumber: "ID-2026-001",
        status: "active",
        fields: {
          name: "Sam Learner",
          className: "Class 5",
          section: "A",
          contactNumber: "9999999999",
        },
      }],
    };
  };
  try {
    const res = response();
    await controller.listMyRecords({
      user: {
        id: "student-user",
        role: "student",
        organizationId: "org-one",
        branchId: "branch-one",
      },
      academicYear: { _id: "year-one" },
    }, res);
    assert.equal(studentFilter.userId, "student-user");
    assert.deepEqual(recordFilter.memberId, { $in: ["student-one"] });
    assert.equal(recordFilter.organizationId, "org-one");
    assert.equal(recordFilter.branchId, "branch-one");
    assert.equal(recordFilter.academicYearId, "year-one");
    assert.equal(res.body.data[0].fields.name, "Sam Learner");
    assert.equal("contactNumber" in res.body.data[0].fields, false);
  } finally {
    Student.findOne = originalStudentFindOne;
    IDCardRecord.find = originalRecordFind;
  }
});

test("teachers without ID card permission receive 403", async () => {
  const middleware = authorize("id_cards", "view");
  const req = {
    user: {
      userType: "tenant",
      role: "teacher",
      roleName: "Teacher",
      permissions: [{ module: "students", action: "view" }],
      moduleAvailability: { id_cards: true },
    },
    method: "GET",
  };
  const res = response();
  let nextCalled = false;
  await middleware(req, res, () => {
    nextCalled = true;
  });
  assert.equal(res.statusCode, 403);
  assert.equal(nextCalled, false);
});

test("staff picker includes active branch teachers and admins only", async () => {
  const originalFind = User.find;
  const users = [
    { _id: "teacher-one", name: "A. Teacher", role: "teacher" },
    { _id: "admin-one", name: "B. Admin", role: "admin" },
  ];
  let filter;
  User.find = (query) => {
    filter = query;
    return {
      select() { return this; },
      sort() { return this; },
      lean: async () => users,
    };
  };
  try {
    const res = response();
    await controller.listStaff({
      user: { organizationId: "org-one", branchId: "branch-one" },
    }, res);
    assert.equal(filter.organizationId, "org-one");
    assert.equal(filter.status, "active");
    assert.deepEqual(filter.role, { $in: ["admin", "teacher"] });
    assert.deepEqual(filter.$or, [
      { branchId: "branch-one" },
      { schoolId: "branch-one" },
      { branchIds: "branch-one" },
    ]);
    assert.deepEqual(res.body.data.map((person) => person._id), ["teacher-one", "admin-one"]);
  } finally {
    User.find = originalFind;
  }
});

test("configured student-card replacement fees are added as Fees invoices", async () => {
  const originalCreate = Fee.create;
  let invoice;
  let options;
  Fee.create = async (documents, createOptions) => {
    invoice = documents[0];
    options = createOptions;
    return documents;
  };
  try {
    const issuedAt = new Date("2026-05-01T00:00:00.000Z");
    await controller.createReplacementFee({
      amount: 25,
      scope: { organizationId: "org-one", branchId: "branch-one", academicYearId: "year-one" },
      student: { _id: "student-one" },
      academicYear: { name: "2026-27" },
      cardNumber: "ID-2026-ABC123",
      reason: "Lost card",
      issuedAt,
      session: "transaction-session",
    });
    assert.equal(invoice.studentId, "student-one");
    assert.equal(invoice.title, "ID card replacement fee");
    assert.equal(invoice.amount, 25);
    assert.equal(invoice.academicYear, "2026-27");
    assert.equal(invoice.dueDate.toISOString(), "2026-05-31T00:00:00.000Z");
    assert.equal(options.session, "transaction-session");
    assert.equal(controller.normalizeTemplate({
      name: "Student ID Card",
      memberType: "student",
      replacementFeeAmount: "25",
    }).replacementFeeAmount, 25);
    assert.equal(controller.normalizeTemplate({
      name: "Staff ID Card",
      memberType: "staff",
      replacementFeeAmount: "25",
    }), null);
  } finally {
    Fee.create = originalCreate;
  }
});

test("missing-photo report returns initials for members without a photo", async () => {
  const originalStudentFind = Student.find;
  const originalUserFind = User.find;
  const originalRecordFind = IDCardRecord.find;
  Student.find = () => ({
    select() {
      return this;
    },
    lean: async () => [{ _id: "student-one", userId: "user-one" }],
  });
  User.find = (filter) => ({
    select() {
      return this;
    },
    lean: async () => filter._id?.$in
      ? [{ _id: "user-one", name: "Sam Learner" }]
      : [],
  });
  IDCardRecord.find = () => ({
    select() {
      return this;
    },
    lean: async () => [],
  });
  try {
    const res = response();
    await controller.reportMissingPhotos({
      user: { organizationId: "org-one", branchId: "branch-one" },
      academicYear: { _id: "year-one" },
    }, res);
    assert.equal(res.body.count, 1);
    assert.deepEqual(res.body.data[0], {
      memberType: "student",
      memberId: "student-one",
      name: "Sam Learner",
      initials: "SL",
    });
  } finally {
    Student.find = originalStudentFind;
    User.find = originalUserFind;
    IDCardRecord.find = originalRecordFind;
  }
});

test("card PDF generation creates front/back CR80 pages with a QR code", async () => {
  const pdf = await controller.createPdf([{
    cardNumber: "ID-2026-ABC123",
    qrToken: "random-qr-token",
    fields: {
      name: "Sam Learner",
      schoolName: "Example School",
      cardNumber: "ID-2026-ABC123",
      photo: { placeholder: "initials", initials: "SL" },
      validUntil: "2027-03-31T00:00:00.000Z",
    },
    printLayout: {
      frontFields: ["photo", "name", "cardNumber"],
      backFields: ["validUntil"],
    },
  }]);
  assert.equal(pdf.subarray(0, 4).toString("ascii"), "%PDF");
  assert.equal((pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length, 2);
});

test("bulk card PDF lays out ten CR80 cards per A4 front/back sheet", async () => {
  const cards = Array.from({ length: 11 }, (_, index) => ({
    cardNumber: `ID-${index + 1}`,
    qrToken: `token-${index + 1}`,
    fields: { name: `Member ${index + 1}`, schoolName: "Example School" },
    printLayout: { frontFields: ["name"], backFields: ["schoolName"] },
  }));
  const pdf = await controller.createPdf(cards);
  const source = pdf.toString("latin1");
  assert.equal((source.match(/\/Type\s*\/Page\b/g) || []).length, 4);
  assert.match(source, /\/MediaBox\s*\[0\s+0\s+595\.28\s+841\.89\]/);
});
