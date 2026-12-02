const assert = require("node:assert/strict");
const test = require("node:test");
const { MODULES, SYSTEM_ROLE_DEFINITIONS } = require("../constants/rolePermissions");
const { DAY_LABELS, dayFromDate, validatePeriods } = require("../services/timetableRules");

const role = (name) => SYSTEM_ROLE_DEFINITIONS.find((item) => item.name === name);
const has = (definition, action) =>
  definition.permissions.some((permission) => permission.module === "timetable" && permission.action === action);

test("timetable role defaults allow viewing/export without teacher edit access", () => {
  assert.ok(MODULES.includes("timetable"));
  const teacher = role("Teacher");
  assert.equal(has(teacher, "view"), true);
  assert.equal(has(teacher, "export"), true);
  assert.equal(has(teacher, "create"), false);
  assert.equal(has(teacher, "edit"), false);
  assert.equal(has(teacher, "delete"), false);
  for (const name of ["Super Admin", "Admin", "Principal"]) {
    const definition = role(name);
    assert.equal(has(definition, "view"), true);
    assert.equal(has(definition, "create"), true);
    assert.equal(has(definition, "edit"), true);
  }
  assert.equal(has(role("Accountant"), "view"), false);
});

test("period definitions reject invalid times, overlaps, and duplicate orders", () => {
  const valid = [
    { order: 1, startTime: "08:00", endTime: "08:45" },
    { order: 2, startTime: "09:00", endTime: "09:45" },
  ];
  assert.equal(validatePeriods(valid).length, 2);
  assert.throws(() => validatePeriods([
    ...valid,
    { order: 3, startTime: "09:30", endTime: "10:00" },
  ]), /overlaps/);
  assert.throws(() => validatePeriods([
    ...valid,
    { order: 2, startTime: "10:00", endTime: "10:30" },
  ]), /unique positive numbers/);
  assert.throws(() => validatePeriods([
    { order: 1, startTime: "09:00", endTime: "08:00" },
  ]), /valid times/);
});

test("date lookup maps weekdays consistently and rejects Sunday substitution", () => {
  assert.equal(dayFromDate("2026-11-30"), "monday");
  assert.equal(DAY_LABELS[dayFromDate("2026-12-05")], "Saturday");
  assert.throws(() => dayFromDate("2026-12-06"), /Monday through Saturday/);
});
