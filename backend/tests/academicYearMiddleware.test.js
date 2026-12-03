const assert = require("node:assert/strict");
const test = require("node:test");
const AcademicYear = require("../models/AcademicYear");
const {
  getAcademicYear,
  requireWritableAcademicYear,
  resolveAcademicYear,
  yearScope,
} = require("../middleware/academicYear");

test("academic year lookup is scoped to the user's organization", () => {
  assert.deepEqual(yearScope({ roleName: "Admin", organizationId: "org-1" }), {
    organizationId: "org-1",
  });
  assert.deepEqual(yearScope({ roleName: "Admin" }), { organizationId: undefined });
  assert.deepEqual(yearScope({ roleName: "Super Admin", organizationId: "org-1" }), {});
});

test("academic year lookup falls back to the year whose dates include today", async (t) => {
  const originalFindOne = AcademicYear.findOne;
  const queries = [];
  const matchingYear = { _id: "year-1", organizationId: "org-1" };
  AcademicYear.findOne = (filter) => {
    queries.push(filter);
    const value = filter.isCurrent ? null : matchingYear;
    return {
      sort() { return this; },
      then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
    };
  };
  t.after(() => { AcademicYear.findOne = originalFindOne; });

  const year = await getAcademicYear({
    user: { organizationId: "org-1" },
    get: () => null,
    query: {},
    body: {},
  });
  assert.equal(year, matchingYear);
  assert.deepEqual(queries[0], {
    organizationId: "org-1",
    isCanonical: { $ne: false },
    isCurrent: true,
  });
  assert.equal(queries[1].organizationId, "org-1");
  assert.ok(queries[1].startDate.$lte instanceof Date);
  assert.ok(queries[1].endDate.$gte instanceof Date);
});

test("missing current and date-matching years return the Academic Years action", async (t) => {
  const originalFindOne = AcademicYear.findOne;
  AcademicYear.findOne = () => ({
    sort() { return this; },
    then(resolve, reject) { return Promise.resolve(null).then(resolve, reject); },
  });
  t.after(() => { AcademicYear.findOne = originalFindOne; });
  const result = { statusCode: null, body: null };
  const response = {
    status(statusCode) { result.statusCode = statusCode; return this; },
    json(body) { result.body = body; return this; },
  };

  await resolveAcademicYear({ user: { organizationId: "org-1" }, get: () => null }, response, () => {
    assert.fail("next should not be called when no year is configured");
  });
  assert.equal(result.statusCode, 409);
  assert.equal(result.body.code, "ACADEMIC_YEAR_REQUIRED");
  assert.deepEqual(result.body.action, { label: "Open Academic Years", path: "/academic-years" });
});

test("closed years reject writes while open years continue", () => {
  const createRequest = (status) => {
    const result = { statusCode: null, body: null, nextCalled: false };
    const response = {
      status(statusCode) {
        result.statusCode = statusCode;
        return this;
      },
      json(body) {
        result.body = body;
        return this;
      },
    };
    requireWritableAcademicYear(
      { academicYear: { status } },
      response,
      () => {
        result.nextCalled = true;
      },
    );
    return result;
  };

  const closed = createRequest("closed");
  assert.equal(closed.statusCode, 403);
  assert.match(closed.body.message, /read-only/);
  assert.equal(closed.nextCalled, false);

  assert.equal(createRequest("active").nextCalled, true);
  assert.equal(createRequest("upcoming").nextCalled, true);
});
