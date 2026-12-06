const assert = require("node:assert/strict");
const test = require("node:test");
const { authorize } = require("../middleware/authMiddleware");
const { MODULES, SYSTEM_ROLE_DEFINITIONS, SYSTEM_ROLE_TO_LEGACY_ROLE } = require("../constants/rolePermissions");
const { gradeFor, rankResults } = require("../services/examResults");

const check = (middleware, user) => {
  const result = { statusCode: 200, next: false, body: null };
  const response = {
    status(code) {
      result.statusCode = code;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };
  middleware({ user }, response, () => { result.next = true; });
  return result;
};

const roleNamed = (name) => {
  const definition = SYSTEM_ROLE_DEFINITIONS.find((role) => role.name === name);
  return {
    definition,
    user: {
      userType: "tenant",
      role: SYSTEM_ROLE_TO_LEGACY_ROLE[name],
      permissions: definition.permissions,
    },
  };
};

test("exam and result modules expose role-appropriate permissions", () => {
  assert.ok(MODULES.includes("exams"));
  assert.ok(MODULES.includes("results"));
  const { user: teacher } = roleNamed("Teacher");
  assert.equal(check(authorize("exams", "edit", { legacyRoles: ["admin", "teacher"] }), teacher).next, true);
  assert.equal(check(authorize("exams", "create", { legacyRoles: ["admin"] }), teacher).statusCode, 403);
  assert.equal(check(authorize("results", "export", { legacyRoles: ["admin", "teacher"] }), teacher).next, true);
  for (const roleName of ["Student", "Parent"]) {
    const { user } = roleNamed(roleName);
    assert.equal(check(authorize("portal", "view", { legacyRoles: ["student", "parent"] }), user).next, true);
    assert.equal(check(authorize("results", "view"), user).statusCode, 403);
    assert.equal(check(authorize("results", "export", { legacyRoles: ["admin", "teacher"] }), user).statusCode, 403);
  }
  const { user: accountant } = roleNamed("Accountant");
  assert.equal(check(authorize("exams", "view"), accountant).statusCode, 403);
});

test("result permissions are included with the exams plan module", () => {
  const { user: admin } = roleNamed("Org Admin");
  admin.moduleAvailability = { exams: true };
  assert.equal(check(authorize("results", "edit"), admin).next, true);

  admin.moduleAvailability.exams = false;
  assert.equal(
    check(authorize("results", "edit"), admin).body.code,
    "MODULE_NOT_INCLUDED",
  );
});

test("grade thresholds handle fractional percentages and rank ties consistently", () => {
  const scheme = {
    ranges: [
      { grade: "A1", minPercentage: 91, maxPercentage: 100, gradePoint: 10 },
      { grade: "A2", minPercentage: 81, maxPercentage: 90, gradePoint: 9 },
      { grade: "E", minPercentage: 0, maxPercentage: 32, gradePoint: 0 },
    ],
  };
  assert.equal(gradeFor(91, scheme).grade, "A1");
  assert.equal(gradeFor(90.5, scheme).grade, "A2");
  assert.equal(gradeFor(24, scheme).grade, "E");

  const rows = rankResults([
    { studentId: "c", total: 70 },
    { studentId: "a", total: 90 },
    { studentId: "b", total: 90 },
  ]);
  assert.deepEqual(rows.map(({ studentId, rank }) => [studentId, rank]), [
    ["a", 1],
    ["b", 1],
    ["c", 3],
  ]);
});
