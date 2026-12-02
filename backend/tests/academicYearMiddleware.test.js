const assert = require("node:assert/strict");
const test = require("node:test");
const {
  requireWritableAcademicYear,
  yearScope,
} = require("../middleware/academicYear");

test("academic year lookup is scoped to the user's school", () => {
  assert.deepEqual(yearScope({ roleName: "Admin", schoolId: "school-1" }), {
    schoolId: "school-1",
  });
  assert.deepEqual(yearScope({ roleName: "Admin" }), { schoolId: null });
  assert.deepEqual(yearScope({ roleName: "Super Admin", schoolId: "school-1" }), {});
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
