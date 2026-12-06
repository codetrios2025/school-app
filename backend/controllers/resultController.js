const Attendance = require("../models/Attendance");
const Exam = require("../models/Exam");
const ExamResult = require("../models/ExamResult");
const ExamSchedule = require("../models/ExamSchedule");
const Mark = require("../models/Mark");
const ExamType = require("../models/ExamType");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const ClassSubject = require("../models/ClassSubject");
const ParentStudentLink = require("../models/ParentStudentLink");
const { getPortalChildren } = require("../services/portalAccess");
const { calculateExamResults } = require("../services/examResults");
const { getReportAvailabilityMessage } = require("../services/examReportAvailability");
const { summarizeMarksReadiness } = require("../services/examMarksReadiness");
const { resolveSchoolBranding } = require("../services/schoolBranding");

const yearScope = (req) => ({
  schoolId: req.user.branchId || req.user.schoolId || null,
  academicYearId: req.academicYear._id,
});
const sendError = (res, error, fallback) =>
  res.status(error.status || 500).json({ success: false, message: error.message || fallback });

const assertTeacherClass = async (req, classId) => {
  if (req.user.role !== "teacher") return;
  const assigned = await ClassSubject.exists({
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    teacherId: req.user.id,
    classId,
    academicYearId: req.academicYear._id,
  });
  if (!assigned) {
    throw Object.assign(new Error("You can only view results for your assigned classes"), { status: 403 });
  }
};

const ownedStudent = async (req, student) => {
  if (req.user.role === "student") {
    return (
      student.status === "active" &&
      String(student.userId?._id || student.userId) === String(req.user.id)
    );
  }
  if (req.user.role === "parent") {
    return Boolean(
      student.status === "active" &&
      await ParentStudentLink.exists({
        parentUserId: req.user.id,
        studentId: student._id,
        schoolId: req.user.branchId || req.user.schoolId || null,
      }),
    );
  }
  return true;
};

const attendanceByStudent = async (req, studentIds) => {
  if (!studentIds.length) return new Map();
  const rows = await Attendance.aggregate([
    {
      $match: {
        ...yearScope(req),
        "records.studentId": { $in: studentIds },
      },
    },
    { $unwind: "$records" },
    { $match: { "records.studentId": { $in: studentIds } } },
    {
      $group: {
        _id: "$records.studentId",
        total: { $sum: 1 },
        present: { $sum: { $cond: [{ $eq: ["$records.status", "present"] }, 1, 0] } },
      },
    },
  ]);
  return new Map(rows.map((row) => [String(row._id), {
    total: row.total,
    present: row.present,
    percentage: row.total ? Number(((row.present / row.total) * 100).toFixed(2)) : 0,
  }]));
};

const settingsForReport = async (req) => {
  const branding = await resolveSchoolBranding(req.user);
  return {
    schoolName: branding.schoolName,
    logoUrl: branding.logoUrl?.startsWith("/school-settings/")
      ? "/results/school-logo"
      : branding.logoUrl,
  };
};

const reportCardFor = async (req, student, { examId } = {}) => {
  const scope = yearScope(req);
  if (examId) {
    const exam = await Exam.findOne({ _id: examId, ...scope });
    if (!exam) throw Object.assign(new Error("Exam not found"), { status: 404 });
    if (exam.status !== "published") {
      throw Object.assign(new Error("Exam is not published"), { status: 409 });
    }
    const unavailableMessage = await getReportAvailabilityMessage({
      scope,
      exam,
      studentId: student._id,
    });
    if (unavailableMessage) {
      throw Object.assign(new Error(unavailableMessage), { status: 409 });
    }
  }
  const enrollment = await StudentEnrollment.findOne({
    ...scope,
    studentId: student._id,
    status: { $in: ["enrolled", "repeated", "promoted"] },
  })
    .populate("classId", "className section")
    .lean();
  const resultFilter = {
    ...scope,
    studentId: student._id,
  };
  if (examId) resultFilter.examId = examId;
  const results = await ExamResult.find(resultFilter)
    .populate({ path: "examId", match: { status: "published" }, select: "name startDate endDate" })
    .populate("examTypeId", "name weightage")
    .populate("classId", "className section")
    .populate("subjects.subjectId", "name")
    .sort({ createdAt: -1 })
    .lean();
  const publishedResults = results.filter((result) => result.examId);
  const [school, attendance] = await Promise.all([
    settingsForReport(req),
    attendanceByStudent(req, [student._id]),
  ]);
  const attendanceSummary = attendance.get(String(student._id)) || { total: 0, present: 0, percentage: 0 };
  return {
    school,
    academicYear: req.academicYear.name,
    student: {
      _id: student._id,
      name: student.userId?.name || "Student",
      admissionNo: student.admissionNo || "",
      rollNumber: enrollment?.rollNumber || student.rollNumber,
      className: enrollment?.classId?.className || "",
      section: enrollment?.classId?.section || "",
    },
    attendance: attendanceSummary,
    results: publishedResults,
  };
};

exports.calculateResults = async (req, res) => {
  try {
    const exam = await Exam.findOne({ _id: req.params.examId, ...yearScope(req) });
    if (!exam) return res.status(404).json({ success: false, message: "Exam not found" });
    if (exam.status !== "marks_entry") {
      return res.status(409).json({ success: false, message: "Enter marks before calculating results" });
    }
    const result = await calculateExamResults(exam);
    return res.json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error, "Unable to calculate exam results");
  }
};

exports.getClassResults = async (req, res) => {
  try {
    await assertTeacherClass(req, req.query.classId);
    const exam = await Exam.findOne({
      _id: req.query.examId,
      classId: req.query.classId,
      ...yearScope(req),
      status: { $in: ["marks_entry", "published"] },
    }).populate("examTypeId", "name weightage");
    if (!exam) return res.status(404).json({ success: false, message: "Exam results are not available for this class" });
    const results = await ExamResult.find({
      ...yearScope(req),
      classId: exam.classId,
      examId: exam._id,
    })
      .populate({ path: "studentId", select: "admissionNo rollNumber userId", populate: { path: "userId", select: "name" } })
      .lean();
    const [scheduleIds, eligibleStudentIds] = await Promise.all([
      ExamSchedule.find({ ...yearScope(req), examId: exam._id }).distinct("_id"),
      StudentEnrollment.find({
        ...yearScope(req),
        classId: exam.classId,
        status: { $in: ["enrolled", "repeated"] },
      }).distinct("studentId"),
    ]);
    const marks = scheduleIds.length && eligibleStudentIds.length
      ? await Mark.find({
        ...yearScope(req),
        examId: exam._id,
        scheduleId: { $in: scheduleIds },
        studentId: { $in: eligibleStudentIds },
      }).select("studentId scheduleId").lean()
      : [];
    const readiness = summarizeMarksReadiness(scheduleIds, eligibleStudentIds, marks);
    const publishedExams = await Exam.find({
      ...yearScope(req),
      classId: exam.classId,
      status: { $in: ["marks_entry", "published"] },
    }).select("_id examTypeId");
    const [allResults, types] = await Promise.all([
      ExamResult.find({
        ...yearScope(req),
        classId: exam.classId,
        examId: { $in: publishedExams.map((item) => item._id) },
      }).select("studentId examTypeId percentage"),
      ExamType.find(yearScope(req)).select("_id weightage"),
    ]);
    const weightByType = new Map(types.map((item) => [String(item._id), item.weightage]));
    const scoresByStudent = new Map();
    for (const result of allResults) {
      const studentId = String(result.studentId);
      if (!scoresByStudent.has(studentId)) scoresByStudent.set(studentId, new Map());
      const byType = scoresByStudent.get(studentId);
      const key = String(result.examTypeId);
      if (!byType.has(key)) byType.set(key, []);
      byType.get(key).push(result.percentage);
    }
    const weightedTotals = new Map();
    for (const [studentId, byType] of scoresByStudent) {
      let weightedSum = 0;
      let weightTotal = 0;
      for (const [typeId, percentages] of byType) {
        const weight = weightByType.get(typeId) || 0;
        if (!weight) continue;
        weightedSum += (percentages.reduce((sum, value) => sum + value, 0) / percentages.length) * weight;
        weightTotal += weight;
      }
      weightedTotals.set(studentId, weightTotal ? Number((weightedSum / weightTotal).toFixed(2)) : null);
    }
    const data = results.map((result) => ({
      _id: result._id,
      studentId: result.studentId?._id,
      name: result.studentId?.userId?.name || "Student",
      admissionNo: result.studentId?.admissionNo || "",
      rank: result.rank,
      total: result.total,
      maxTotal: result.maxTotal,
      percentage: result.percentage,
      grade: result.grade,
      isPassed: result.isPassed,
      weightedTotal: weightedTotals.get(String(result.studentId?._id)) ?? null,
    })).sort((left, right) => left.rank - right.rank);
    const passed = data.filter((item) => item.isPassed).length;
    return res.json({
      success: true,
      data,
      calculated: data.length > 0,
      message: data.length ? null : "Results have not been calculated yet.",
      exam: { _id: exam._id, name: exam.name, examType: exam.examTypeId?.name, status: exam.status },
      summary: {
        passPercentage: data.length ? Number(((passed / data.length) * 100).toFixed(2)) : 0,
        topper: data[0] || null,
        average: data.length ? Number((data.reduce((sum, item) => sum + item.percentage, 0) / data.length).toFixed(2)) : 0,
        failCount: data.length - passed,
      },
      readiness,
    });
  } catch (error) {
    return sendError(res, error, "Unable to load class results");
  }
};

exports.getStudentReportCard = async (req, res) => {
  try {
    const student = await Student.findById(req.params.studentId)
      .populate("userId", "name email")
      .lean();
    if (!student) return res.status(404).json({ success: false, message: "Student not found" });
    if (!(await ownedStudent(req, student))) {
      return res.status(403).json({ success: false, message: "You cannot view this student's report card" });
    }
    const enrollment = await StudentEnrollment.findOne({
      ...yearScope(req),
      studentId: student._id,
      status: { $in: ["enrolled", "repeated", "promoted"] },
    });
    if (!enrollment) return res.status(404).json({ success: false, message: "Student is not enrolled in the selected academic year" });
    await assertTeacherClass(req, enrollment.classId);
    const data = await reportCardFor(req, student, { examId: req.query.examId });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load student report card");
  }
};

exports.getMyReportCards = async (req, res) => {
  try {
    const linkedChildren = await getPortalChildren(req);
    const students = linkedChildren.map(({ student }) => student);
    const data = await Promise.all(students.map((student) => reportCardFor(req, student)));
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load report cards");
  }
};

exports.getClassReportCards = async (req, res) => {
  try {
    if (!req.query.examId) return res.status(400).json({ success: false, message: "Select an exam for the class report cards" });
    await assertTeacherClass(req, req.params.classId);
    const scope = yearScope(req);
    const exam = await Exam.findOne({
      _id: req.query.examId,
      classId: req.params.classId,
      ...scope,
    }).populate("examTypeId", "name weightage").populate("classId", "className section");
    if (!exam) return res.status(404).json({ success: false, message: "Exam not found" });
    if (exam.status !== "published") {
      return res.status(409).json({ success: false, message: "Exam is not published" });
    }
    const unavailableMessage = await getReportAvailabilityMessage({ scope, exam });
    if (unavailableMessage) {
      return res.status(409).json({ success: false, message: unavailableMessage });
    }
    const [enrollments, results, attendance, school] = await Promise.all([
      StudentEnrollment.find({
        ...scope,
        classId: req.params.classId,
        status: { $in: ["enrolled", "repeated"] },
      })
        .populate({ path: "studentId", select: "admissionNo userId", populate: { path: "userId", select: "name" } })
        .populate("classId", "className section")
        .sort({ rollNumber: 1 })
        .lean(),
      ExamResult.find({ ...scope, examId: exam._id })
        .populate("subjects.subjectId", "name")
        .lean(),
      Attendance.aggregate([
        { $match: { ...scope, classId: exam.classId } },
        { $unwind: "$records" },
        {
          $group: {
            _id: "$records.studentId",
            total: { $sum: 1 },
            present: { $sum: { $cond: [{ $eq: ["$records.status", "present"] }, 1, 0] } },
          },
        },
      ]),
      settingsForReport(req),
    ]);
    const resultByStudent = new Map(results.map((result) => [String(result.studentId), result]));
    const attendanceById = new Map(attendance.map((row) => [String(row._id), row]));
    const cards = enrollments.filter((entry) => entry.studentId).map((entry) => {
      const studentId = String(entry.studentId._id);
      const result = resultByStudent.get(studentId);
      const attendanceRow = attendanceById.get(studentId);
      return {
        student: {
          _id: entry.studentId._id,
          name: entry.studentId.userId?.name || "Student",
          admissionNo: entry.studentId.admissionNo || "",
          rollNumber: entry.rollNumber,
          className: exam.section ? `${entry.classId?.className || ""} ${exam.section}`.trim() : entry.classId?.className || "",
        },
        exam: { _id: exam._id, name: exam.name, examType: exam.examTypeId?.name },
        result: result || null,
        attendance: {
          total: attendanceRow?.total || 0,
          present: attendanceRow?.present || 0,
          percentage: attendanceRow?.total ? Number(((attendanceRow.present / attendanceRow.total) * 100).toFixed(2)) : 0,
        },
        school,
        academicYear: req.academicYear.name,
      };
    });
    return res.json({ success: true, data: cards });
  } catch (error) {
    return sendError(res, error, "Unable to load class report cards");
  }
};
