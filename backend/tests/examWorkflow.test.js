const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const ExamResult = require("../models/ExamResult");
const ExamSchedule = require("../models/ExamSchedule");
const Mark = require("../models/Mark");
const StudentEnrollment = require("../models/StudentEnrollment");
const { getReportAvailabilityMessage } = require("../services/examReportAvailability");
const { validateExamTypeWeightages } = require("../services/examResults");

const originalCounts = {
  schedules: ExamSchedule.find,
  enrollments: StudentEnrollment.find,
  marks: Mark.countDocuments,
  results: ExamResult.countDocuments,
};

afterEach(() => {
  ExamSchedule.find = originalCounts.schedules;
  StudentEnrollment.find = originalCounts.enrollments;
  Mark.countDocuments = originalCounts.marks;
  ExamResult.countDocuments = originalCounts.results;
});

const reportAvailability = () => getReportAvailabilityMessage({
  scope: { schoolId: "branch", academicYearId: "year" },
  exam: { _id: "exam", classId: "class" },
  studentId: "student",
});

test("report card availability explains missing schedule, marks, and calculated results", async () => {
  ExamSchedule.find = () => ({ distinct: async () => [] });
  assert.equal(await reportAvailability(), "No subjects are scheduled for this exam.");

  ExamSchedule.find = () => ({ distinct: async () => ["schedule-a", "schedule-b"] });
  StudentEnrollment.find = () => ({ distinct: async () => ["student"] });
  Mark.countDocuments = async () => 1;
  assert.equal(await reportAvailability(), "Marks are missing for one or more scheduled subjects.");

  Mark.countDocuments = async () => 2;
  ExamResult.countDocuments = async () => 0;
  assert.equal(await reportAvailability(), "Results have not been calculated for this exam.");

  ExamResult.countDocuments = async () => 1;
  assert.equal(await reportAvailability(), null);
});

test("report card availability identifies exams with no eligible enrollment", async () => {
  ExamSchedule.find = () => ({ distinct: async () => ["schedule"] });
  StudentEnrollment.find = () => ({ distinct: async () => [] });
  assert.equal(
    await reportAvailability(),
    "The student is not enrolled in this exam's class for the selected academic year.",
  );
});

test("results require active exam type weightages to total exactly 100 percent", () => {
  assert.doesNotThrow(() => validateExamTypeWeightages([{ weightage: 40 }, { weightage: 60 }]));
  assert.throws(
    () => validateExamTypeWeightages([{ weightage: 40 }, { weightage: 50 }]),
    { status: 409, message: /must total 100%/ },
  );
});
