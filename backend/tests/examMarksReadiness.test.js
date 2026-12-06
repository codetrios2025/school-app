const assert = require("node:assert/strict");
const test = require("node:test");
const { summarizeMarksReadiness } = require("../services/examMarksReadiness");

test("exam readiness requires a mark for every eligible student and scheduled subject", () => {
  const scheduleIds = ["math", "science"];
  const students = ["student-1", "student-2"];
  const marks = [
    { studentId: "student-1", scheduleId: "math" },
    { studentId: "student-1", scheduleId: "science" },
    { studentId: "student-2", scheduleId: "math" },
    { studentId: "student-2", scheduleId: "math" },
    { studentId: "outside-class", scheduleId: "science" },
  ];

  assert.deepEqual(summarizeMarksReadiness(scheduleIds, students, marks), {
    eligibleStudents: 2,
    completeStudents: 1,
    marksEntered: 3,
    marksRequired: 4,
    ready: false,
  });
  assert.equal(summarizeMarksReadiness(scheduleIds, students, [
    ...marks,
    { studentId: "student-2", scheduleId: "science" },
  ]).ready, true);
});
