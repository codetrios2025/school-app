const ExamSchedule = require("../models/ExamSchedule");
const ExamResult = require("../models/ExamResult");
const GradingScheme = require("../models/GradingScheme");
const Mark = require("../models/Mark");
const ExamType = require("../models/ExamType");
const StudentEnrollment = require("../models/StudentEnrollment");

const validateExamTypeWeightages = (types) => {
  const total = types.reduce((sum, type) => sum + Number(type.weightage || 0), 0);
  if (Math.abs(total - 100) > 0.01) {
    throw Object.assign(
      new Error(`Active exam type weightages must total 100% (currently ${Number(total.toFixed(2))}%)`),
      { status: 409 },
    );
  }
};

const gradeFor = (percentage, scheme) => {
  const range = [...scheme.ranges]
    .sort((left, right) => right.minPercentage - left.minPercentage)
    .find((item) => percentage >= item.minPercentage);
  return range || [...scheme.ranges].sort((left, right) => left.minPercentage - right.minPercentage)[0];
};

const rankResults = (rows) => {
  const sorted = [...rows].sort(
    (left, right) =>
      right.total - left.total ||
      String(left.studentId).localeCompare(String(right.studentId)),
  );
  let currentRank = 0;
  let previousTotal = null;
  sorted.forEach((row, index) => {
    if (row.total !== previousTotal) currentRank = index + 1;
    row.rank = currentRank;
    previousTotal = row.total;
  });
  return sorted;
};

const calculateExamResults = async (exam) => {
  const scope = {
    academicYearId: exam.academicYearId,
    schoolId: exam.schoolId || null,
  };
  const [schedules, enrollments, scheme, examTypes] = await Promise.all([
    ExamSchedule.find({ ...scope, examId: exam._id })
      .populate("subjectId", "name")
      .sort({ date: 1, startTime: 1, _id: 1 })
      .lean(),
    StudentEnrollment.find({
      ...scope,
      classId: exam.classId,
      status: { $in: ["enrolled", "repeated"] },
    })
      .populate({ path: "studentId", select: "admissionNo status userId", populate: { path: "userId", select: "name" } })
      .sort({ rollNumber: 1, _id: 1 })
      .lean(),
    GradingScheme.findOne({ ...scope, isDefault: true }).lean(),
    ExamType.find({ ...scope, isActive: true }).select("weightage").lean(),
  ]);
  validateExamTypeWeightages(examTypes);
  if (!schedules.length) throw Object.assign(new Error("Add at least one subject to the exam schedule"), { status: 409 });
  const activeEnrollments = enrollments.filter((enrollment) => enrollment.studentId);
  if (!activeEnrollments.length) throw Object.assign(new Error("The selected class has no active students"), { status: 409 });
  if (!scheme) throw Object.assign(new Error("Set a default grading scheme before calculating results"), { status: 409 });

  const marks = await Mark.find({
    ...scope,
    examId: exam._id,
    scheduleId: { $in: schedules.map((schedule) => schedule._id) },
  }).lean();
  const markByKey = new Map(
    marks.map((mark) => [`${mark.scheduleId}:${mark.studentId}`, mark]),
  );
  const missingCount = activeEnrollments.reduce((count, enrollment) =>
    count + schedules.filter((schedule) =>
      !markByKey.has(`${schedule._id}:${enrollment.studentId._id}`),
    ).length, 0);
  if (missingCount) {
    throw Object.assign(
      new Error(`${missingCount} student-subject marks are missing`),
      { status: 409 },
    );
  }

  const rows = activeEnrollments.map((enrollment) => {
    const subjects = schedules.map((schedule) => {
      const mark = markByKey.get(`${schedule._id}:${enrollment.studentId._id}`);
      const percentage = Number(((mark.marksObtained / schedule.maxMarks) * 100).toFixed(2));
      const grade = gradeFor(percentage, scheme);
      return {
        scheduleId: schedule._id,
        subjectId: schedule.subjectId?._id,
        marksObtained: mark.marksObtained,
        maxMarks: schedule.maxMarks,
        passMarks: schedule.passMarks,
        grade: grade?.grade || "E",
        remarks: mark.remarks || "",
        isAbsent: mark.isAbsent,
        isPassed: !mark.isAbsent && mark.marksObtained >= schedule.passMarks,
      };
    });
    const total = subjects.reduce((sum, subject) => sum + subject.marksObtained, 0);
    const maxTotal = subjects.reduce((sum, subject) => sum + subject.maxMarks, 0);
    const percentage = maxTotal ? Number(((total / maxTotal) * 100).toFixed(2)) : 0;
    const overallGrade = gradeFor(percentage, scheme);
    return {
      examId: exam._id,
      examTypeId: exam.examTypeId,
      classId: exam.classId,
      studentId: enrollment.studentId._id,
      total,
      maxTotal,
      percentage,
      grade: overallGrade?.grade || "E",
      gradePoint: overallGrade?.gradePoint || 0,
      rank: 0,
      isPassed: percentage >= scheme.passPercentage && subjects.every((subject) => subject.isPassed),
      subjects,
      schoolId: exam.schoolId || null,
      academicYearId: exam.academicYearId,
      calculatedAt: new Date(),
    };
  });

  const rankedRows = rankResults(rows);

  await ExamResult.bulkWrite(rankedRows.map((row) => ({
    updateOne: {
      filter: { ...scope, examId: exam._id, studentId: row.studentId },
      update: { $set: row },
      upsert: true,
    },
  })));
  await ExamResult.deleteMany({
    ...scope,
    examId: exam._id,
    studentId: { $nin: rankedRows.map((row) => row.studentId) },
  });
  return { count: rankedRows.length, passCount: rankedRows.filter((row) => row.isPassed).length };
};

module.exports = {
  calculateExamResults,
  gradeFor,
  rankResults,
  validateExamTypeWeightages,
};
