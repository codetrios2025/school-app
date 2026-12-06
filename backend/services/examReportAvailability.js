const ExamResult = require("../models/ExamResult");
const ExamSchedule = require("../models/ExamSchedule");
const Mark = require("../models/Mark");
const StudentEnrollment = require("../models/StudentEnrollment");

const activeEnrollmentStatuses = ["enrolled", "repeated"];

const getReportAvailabilityMessage = async ({ scope, exam, studentId }) => {
  const scheduleIds = await ExamSchedule.find({ ...scope, examId: exam._id }).distinct("_id");
  if (!scheduleIds.length) return "No subjects are scheduled for this exam.";

  const enrollmentFilter = {
    ...scope,
    classId: exam.classId,
    status: { $in: activeEnrollmentStatuses },
    ...(studentId ? { studentId } : {}),
  };
  const studentIds = await StudentEnrollment.find(enrollmentFilter).distinct("studentId");
  if (!studentIds.length) {
    return studentId
      ? "The student is not enrolled in this exam's class for the selected academic year."
      : "The class has no active students enrolled for the selected academic year.";
  }

  const markCount = await Mark.countDocuments({
    ...scope,
    examId: exam._id,
    scheduleId: { $in: scheduleIds },
    studentId: { $in: studentIds },
  });
  if (markCount < scheduleIds.length * studentIds.length) {
    return "Marks are missing for one or more scheduled subjects.";
  }

  const resultCount = await ExamResult.countDocuments({
    ...scope,
    examId: exam._id,
    studentId: { $in: studentIds },
  });
  if (resultCount < studentIds.length) {
    return "Results have not been calculated for this exam.";
  }
  return null;
};

module.exports = { getReportAvailabilityMessage };
