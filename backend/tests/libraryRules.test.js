const assert = require("node:assert/strict");
const test = require("node:test");
const {
  activeLoanForTitle,
  calculateOverdueFine,
  editableCopyStatuses,
  formatAccessionNumber,
  validateCopyStatusChange,
} = require("../services/libraryRules");
const LibraryBook = require("../models/LibraryBook");
const LibraryCopy = require("../models/LibraryCopy");
const LibraryTransaction = require("../models/LibraryTransaction");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const LibrarySettings = require("../models/LibrarySettings");
const LibraryLoan = require("../models/LibraryLoan");
const LibraryFine = require("../models/LibraryFine");
const libraryController = require("../controllers/libraryController");

test("overdue fine excludes grace days and calendar holidays and applies the cap", () => {
  const result = calculateOverdueFine({
    dueAt: "2026-03-01T00:00:00.000Z",
    returnedAt: "2026-03-07T00:00:00.000Z",
    finePerDayPaise: 100,
    graceDays: 1,
    maxFinePerBookPaise: 1000,
    skippedDates: ["2026-03-04"],
  });
  assert.deepEqual(result, { lateDays: 6, skippedDays: 1, fineDays: 4, amountPaise: 400 });
  assert.equal(calculateOverdueFine({
    dueAt: "2026-03-01",
    returnedAt: "2026-03-07",
    finePerDayPaise: 100,
    graceDays: 0,
    maxFinePerBookPaise: 250,
  }).amountPaise, 250);
});

test("accession numbers are normalized and padded", () => {
  assert.equal(formatAccessionNumber("lib-", 42, 5), "LIB-00042");
  assert.throws(() => formatAccessionNumber("!!!", 1), /prefix/);
});

test("active loans identify the same title regardless of populated or raw book ids", () => {
  const heldLoan = {
    bookId: { _id: "aaaaaaaaaaaaaaaaaaaaaaaa", title: "Dummy Book" },
    copyId: { accessionNumber: "LIB-0001" },
  };
  assert.equal(activeLoanForTitle([heldLoan], "aaaaaaaaaaaaaaaaaaaaaaaa"), heldLoan);
  assert.equal(activeLoanForTitle([heldLoan], "bbbbbbbbbbbbbbbbbbbbbbbb"), undefined);
});

test("copy edit statuses are restricted and issued or reserved copies cannot be reset manually", () => {
  assert.deepEqual(editableCopyStatuses, ["available", "damaged", "withdrawn", "lost"]);
  assert.doesNotThrow(() => validateCopyStatusChange("available", "lost"));
  assert.throws(
    () => validateCopyStatusChange("issued", "available"),
    /Issued or reserved copies cannot have their status changed manually/,
  );
  assert.throws(
    () => validateCopyStatusChange("reserved", "damaged"),
    /Issued or reserved copies cannot have their status changed manually/,
  );
  assert.throws(() => validateCopyStatusChange("available", "reserved"), /allowed copy status/);
});

test("Library records are branch-scoped and transactions reject in-place save updates", async () => {
  assert.ok(LibraryBook.schema.path("withdrawnAt"));
  assert.ok(LibraryCopy.schema.path("rack"));
  for (const Model of [LibraryBook, LibraryCopy, LibraryTransaction]) {
    assert.equal(Model.schema.path("organizationId").isRequired, true);
    assert.equal(Model.schema.path("branchId").isRequired, true);
  }
  const transaction = new LibraryTransaction({
    organizationId: "aaaaaaaaaaaaaaaaaaaaaaaa",
    branchId: "bbbbbbbbbbbbbbbbbbbbbbbb",
    kind: "issued",
    createdBy: "cccccccccccccccccccccccc",
  });
  transaction.isNew = false;
  const appendOnlyHook = LibraryTransaction.schema.s.hooks._pres
    .get("save")
    .find(({ fn }) => fn.name === "rejectTransactionRewrite");
  assert.ok(appendOnlyHook);
  assert.throws(
    () => appendOnlyHook.fn.call(transaction),
    /append-only/,
  );
});

test("multiple copies of one title are disallowed unless a branch enables the setting", () => {
  const settings = new LibrarySettings({
    organizationId: "aaaaaaaaaaaaaaaaaaaaaaaa",
    branchId: "bbbbbbbbbbbbbbbbbbbbbbbb",
  });
  assert.equal(settings.allowMultipleCopiesSameTitle, false);
  settings.allowMultipleCopiesSameTitle = true;
  assert.equal(settings.allowMultipleCopiesSameTitle, true);
});

test("member eligibility uses the active enrollment and branch-scoped student record", async (t) => {
  const organizationId = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const branchId = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const academicYearId = "cccccccccccccccccccccccc";
  const memberId = "dddddddddddddddddddddddd";
  let studentQuery;
  let enrollmentQuery;
  const chain = (result) => ({
    select() { return this; },
    populate() { return this; },
    sort() { return this; },
    lean: async () => result,
  });
  t.mock.method(Student, "findOne", (query) => {
    studentQuery = query;
    return chain({
      _id: memberId,
      admissionNo: "ADM-100",
      userId: { _id: "eeeeeeeeeeeeeeeeeeeeeeee", name: "Sam Student", status: "active" },
      classId: { className: "Old class", section: "X" },
    });
  });
  t.mock.method(StudentEnrollment, "findOne", (query) => {
    enrollmentQuery = query;
    return chain({
      _id: "ffffffffffffffffffffffff",
      classId: { className: "Grade 1", section: "A" },
    });
  });
  t.mock.method(LibrarySettings, "findOne", async () => ({
    memberRules: { student: { maxBooks: 2, loanDays: 14 } },
    maxUnpaidFinePaise: 50000,
  }));
  t.mock.method(LibraryLoan, "find", () => chain([]));
  t.mock.method(LibraryFine, "find", () => chain([]));

  let responseStatus = 200;
  let responseBody;
  await libraryController.getMemberEligibility({
    user: { organizationId, branchId },
    academicYear: { _id: academicYearId },
    params: { memberType: "student", memberId },
  }, {
    status(status) { responseStatus = status; return this; },
    json(body) { responseBody = body; return this; },
  });

  assert.equal(responseStatus, 200);
  assert.deepEqual(studentQuery, { _id: memberId, organizationId, branchId, status: "active" });
  assert.deepEqual(enrollmentQuery, {
    organizationId,
    branchId,
    studentId: memberId,
    academicYearId,
    status: { $in: ["enrolled", "promoted", "repeated"] },
  });
  assert.equal(responseBody.data.member.className, "Grade 1 - A");
  assert.equal(responseBody.data.eligible, true);
  assert.equal(responseBody.data.remainingBookLimit, 2);
});
