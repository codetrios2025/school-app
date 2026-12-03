const Attendance = require("../models/Attendance");
const Exam = require("../models/Exam");
const ExamResult = require("../models/ExamResult");
const Fee = require("../models/Fee");
const Notification = require("../models/Notification");
const PeriodTemplate = require("../models/PeriodTemplate");
const PortalAssignment = require("../models/PortalAssignment");
const SchoolSettings = require("../models/SchoolSettings");
const StudentEnrollment = require("../models/StudentEnrollment");
const Subject = require("../models/Subject");
const TeacherAssignment = require("../models/TeacherAssignment");
const TimetableEntry = require("../models/TimetableEntry");
const User = require("../models/User");
const { getPortalChildren, getPortalStudent } = require("../services/portalAccess");
const { getSchoolLogo } = require("./schoolSettingsController");
const { resolveSchoolBranding } = require("../services/schoolBranding");

const scopeFor = (req) => ({
  schoolId: req.user.branchId || req.user.schoolId || null,
  academicYearId: req.academicYear._id,
});
const serializeFee = (fee) => {
  const paid = (fee.payments || []).reduce((sum, payment) => sum + payment.amount, 0);
  const balance = Math.max(0, fee.amount - paid);
  const today = new Date().toISOString().slice(0, 10);
  const dueDate = fee.dueDate ? new Date(fee.dueDate).toISOString().slice(0, 10) : "";
  return {
    _id: fee._id,
    title: fee.title,
    academicYear: fee.academicYear,
    amount: fee.amount,
    currency: fee.currency,
    dueDate: fee.dueDate,
    paidAmount: paid,
    balance,
    status: balance <= 0 ? "paid" : dueDate && dueDate < today ? "overdue" : paid > 0 ? "partial" : "pending",
  };
};
const sendError = (res, error, fallback) =>
  res.status(error.status || 500).json({ success: false, message: error.message || fallback });

const attendanceFor = async (req, studentId, month) => {
  const match = {
    ...scopeFor(req),
    "records.studentId": studentId,
    ...(month ? { date: new RegExp(`^${month}`) } : {}),
  };
  const rows = await Attendance.find(match)
    .select("date records")
    .sort({ date: -1 })
    .lean();
  const records = [];
  rows.forEach((attendance) => {
    attendance.records.forEach((record) => {
      if (String(record.studentId) === String(studentId)) {
        records.push({
          _id: `${attendance._id}-${studentId}`,
          date: attendance.date,
          status: record.status,
        });
      }
    });
  });
  const present = records.filter((record) => record.status === "present").length;
  const absent = records.filter((record) => record.status === "absent").length;
  const late = records.filter((record) => record.status === "late").length;
  return {
    records,
    summary: {
      total: records.length,
      present,
      absent,
      late,
      percentage: records.length ? Number(((present / records.length) * 100).toFixed(2)) : 0,
    },
  };
};

const feesFor = async (req, studentId) => {
  const fees = await Fee.find({ ...scopeFor(req), studentId }).sort({ dueDate: 1 }).lean();
  return fees.map(serializeFee);
};

const notificationsFor = async (req, student, enrollment) => {
  const studentUserId = student.userId?._id || student.userId;
  const recipients = [req.user.id, studentUserId].filter(Boolean);
  const query = {
    $or: [
      { recipients: { $in: recipients } },
      ...(enrollment.classId ? [{ type: "class", classId: enrollment.classId._id || enrollment.classId }] : []),
    ],
  };
  return Notification.find(query)
    .populate("sender", "name")
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();
};

const studentSummary = ({ student, enrollment }) => ({
  _id: student._id,
  name: student.userId?.name || "Student",
  email: student.userId?.email || "",
  admissionNo: student.admissionNo || "",
  rollNumber: enrollment.rollNumber,
  status: student.status,
  classId: enrollment.classId?._id || enrollment.classId,
  className: enrollment.classId?.className || "",
  section: enrollment.classId?.section || "",
  gender: student.gender || "",
  dateOfBirth: student.dateOfBirth || null,
});

const publishedResults = async (req, studentId) => {
  const results = await ExamResult.find({ ...scopeFor(req), studentId })
    .populate({ path: "examId", match: { status: "published" }, select: "name status startDate endDate" })
    .populate("examTypeId", "name weightage")
    .populate("subjects.subjectId", "name")
    .sort({ createdAt: -1 })
    .lean();
  return results.filter((result) => result.examId);
};

const classAssignments = async (req, classId) => {
  const today = new Date().toISOString().slice(0, 10);
  const items = await PortalAssignment.find({
    ...scopeFor(req),
    classId,
  })
    .populate("subjectId", "name")
    .sort({ dueDate: 1 })
    .lean();
  return items.map((item) => ({
    ...item,
    status: new Date(item.dueDate).toISOString().slice(0, 10) < today ? "overdue" : "pending",
  }));
};

const upcomingExams = async (req, classId) =>
  Exam.find({
    ...scopeFor(req),
    classId,
    status: { $in: ["ongoing", "marks_entry", "published"] },
    endDate: { $gte: new Date() },
  })
    .populate("examTypeId", "name")
    .sort({ startDate: 1 })
    .limit(5)
    .lean();

exports.getChildren = async (req, res) => {
  try {
    const children = await getPortalChildren(req);
    return res.json({
      success: true,
      data: children.map((child) => studentSummary(child)),
    });
  } catch (error) {
    return sendError(res, error, "Unable to load linked students");
  }
};

exports.getIdentity = async (req, res) => {
  try {
    const branding = await resolveSchoolBranding(req.user);
    return res.json({
      success: true,
      data: {
        schoolName: branding.schoolName,
        logoUrl: branding.logoUrl?.startsWith("/school-settings/")
          ? "/portal/logo"
          : branding.logoUrl,
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load school identity");
  }
};

exports.getSchoolLogo = getSchoolLogo;

exports.getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("name email role schoolId").lean();
    if (!user) return res.status(404).json({ success: false, message: "Account not found" });
    const children = await getPortalChildren(req);
    const selected = req.query.studentId
      ? await getPortalStudent(req, req.query.studentId)
      : null;
    return res.json({
      success: true,
      data: {
        account: { name: user.name, email: user.email, role: req.user.roleName },
        student: selected ? studentSummary(selected) : null,
        children: children.map(studentSummary),
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load profile");
  }
};

exports.getDashboard = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const student = studentSummary(owned);
    const classId = owned.enrollment.classId?._id || owned.enrollment.classId;
    const [attendance, fees, assignments, exams, notices] = await Promise.all([
      attendanceFor(req, owned.student._id),
      feesFor(req, owned.student._id),
      classAssignments(req, classId),
      upcomingExams(req, classId),
      notificationsFor(req, owned.student, owned.enrollment),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const day = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][
      new Date(`${today}T00:00:00.000Z`).getUTCDay()
    ];
    const [periodEntries, branding] = await Promise.all([
      TimetableEntry.find({ ...scopeFor(req), classId, day })
        .populate("subjectId", "name")
        .populate("teacherId", "name")
        .populate("templateId", "periods")
        .sort({ periodOrder: 1 })
        .lean(),
      SchoolSettings.findOne({ key: "school" }).select("schoolName logo.filename").lean(),
    ]);
    const todaySchedule = periodEntries.map((entry) => ({
      ...entry,
      period: entry.templateId?.periods?.find((period) => period.order === entry.periodOrder) || null,
    }));
    return res.json({
      success: true,
      data: {
        student,
        attendance: attendance.summary,
        pendingAssignments: assignments.filter((item) => item.status === "pending").length,
        feeDue: fees.reduce((sum, fee) => sum + fee.balance, 0),
        nextExam: exams[0] || null,
        todaySchedule,
        notifications: notices.slice(0, 5),
        upcomingEvents: [
          ...exams.map((exam) => ({ _id: exam._id, title: exam.name, date: exam.startDate, type: "exam" })),
          ...assignments
            .filter((item) => new Date(item.dueDate).toISOString().slice(0, 10) >= today)
            .slice(0, 5)
            .map((item) => ({ _id: item._id, title: item.title, date: item.dueDate, type: "assignment" })),
        ].sort((left, right) => new Date(left.date) - new Date(right.date)).slice(0, 8),
        today,
        school: {
          schoolName: branding?.schoolName || "School",
          logoUrl: branding?.logo?.filename ? "/portal/logo" : null,
        },
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load portal dashboard");
  }
};

exports.getAttendance = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const month = req.query.month;
    const data = await attendanceFor(req, owned.student._id, month);
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load attendance");
  }
};

exports.getTimetable = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const classId = owned.enrollment.classId?._id || owned.enrollment.classId;
    const [entries, template] = await Promise.all([
      TimetableEntry.find({ ...scopeFor(req), classId })
        .populate("subjectId", "name")
        .populate("teacherId", "name")
        .populate("templateId", "name periods workingDays")
        .sort({ day: 1, periodOrder: 1 })
        .lean(),
      PeriodTemplate.findOne({ ...scopeFor(req), isDefault: true }).lean(),
    ]);
    return res.json({ success: true, data: { class: studentSummary(owned), template, entries } });
  } catch (error) {
    return sendError(res, error, "Unable to load timetable");
  }
};

exports.getAssignments = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const classId = owned.enrollment.classId?._id || owned.enrollment.classId;
    const data = await classAssignments(req, classId);
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load assignments");
  }
};

exports.createAssignment = async (req, res) => {
  try {
    const classId = req.body.classId;
    if (req.user.role === "teacher") {
      const assigned = await TeacherAssignment.exists({
        teacherId: req.user.id,
        classId,
        subjectId: req.body.subjectId,
        academicYearId: req.academicYear._id,
      });
      if (!assigned) {
        return res.status(403).json({ success: false, message: "You can only assign work to your assigned classes and subjects" });
      }
    }
    const assignedSubject = await TeacherAssignment.exists({
      academicYearId: req.academicYear._id,
      classId,
      subjectId: req.body.subjectId,
    });
    const enrolledClass = await StudentEnrollment.exists({
      ...scopeFor(req),
      classId,
      status: { $in: ["enrolled", "repeated", "promoted"] },
    });
    if (!assignedSubject || !enrolledClass) {
      return res.status(400).json({
        success: false,
        message: "Select a current class and a subject assigned to that class",
      });
    }
    const [schoolClass, subject] = await Promise.all([
      require("../models/Class").findById(classId),
      Subject.findById(req.body.subjectId),
    ]);
    if (!schoolClass || !subject) {
      return res.status(404).json({ success: false, message: "Class or subject not found" });
    }
    const assignment = await PortalAssignment.create({
      ...scopeFor(req),
      classId,
      subjectId: subject._id,
      title: req.body.title,
      description: req.body.description || "",
      dueDate: req.body.dueDate,
      createdBy: req.user.id,
    });
    return res.status(201).json({ success: true, data: assignment });
  } catch (error) {
    return sendError(res, error, "Unable to create assignment");
  }
};

exports.getResults = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const data = await publishedResults(req, owned.student._id);
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load published results");
  }
};

exports.getReportCard = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const exam = await Exam.findOne({
      _id: req.params.examId,
      ...scopeFor(req),
      status: "published",
    })
      .populate("examTypeId", "name")
      .lean();
    if (!exam) return res.status(404).json({ success: false, message: "Published exam not found" });
    const result = await ExamResult.findOne({
      ...scopeFor(req),
      examId: exam._id,
      studentId: owned.student._id,
    })
      .populate("examTypeId", "name")
      .populate("subjects.subjectId", "name")
      .lean();
    if (!result) return res.status(404).json({ success: false, message: "Published report card not found" });
    const [attendance, branding] = await Promise.all([
      attendanceFor(req, owned.student._id),
      SchoolSettings.findOne({ key: "school" }).select("schoolName logo.filename").lean(),
    ]);
    return res.json({
      success: true,
      data: {
        school: {
          schoolName: branding?.schoolName || "School",
          logoUrl: branding?.logo?.filename ? "/portal/logo" : null,
        },
        academicYear: req.academicYear.name,
        student: studentSummary(owned),
        attendance: attendance.summary,
        exam: { name: exam.name, examType: exam.examTypeId?.name || "" },
        result: { ...result, examId: exam },
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load report card");
  }
};

exports.getFees = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const data = await feesFor(req, owned.student._id);
    return res.json({
      success: true,
      data: {
        invoices: data,
        paid: data.reduce((sum, fee) => sum + fee.paidAmount, 0),
        due: data.reduce((sum, fee) => sum + fee.balance, 0),
      },
    });
  } catch (error) {
    return sendError(res, error, "Unable to load fees");
  }
};

exports.getNotifications = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const data = await notificationsFor(req, owned.student, owned.enrollment);
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load notifications");
  }
};

exports.getCalendar = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const classId = owned.enrollment.classId?._id || owned.enrollment.classId;
    const [exams, assignments, notices] = await Promise.all([
      upcomingExams(req, classId),
      classAssignments(req, classId),
      notificationsFor(req, owned.student, owned.enrollment),
    ]);
    const events = [
      ...exams.map((exam) => ({ _id: exam._id, title: exam.name, date: exam.startDate, type: "exam" })),
      ...assignments.map((item) => ({ _id: item._id, title: item.title, date: item.dueDate, type: "assignment" })),
    ].sort((left, right) => new Date(left.date) - new Date(right.date));
    return res.json({ success: true, data: { events, notices } });
  } catch (error) {
    return sendError(res, error, "Unable to load school calendar");
  }
};

