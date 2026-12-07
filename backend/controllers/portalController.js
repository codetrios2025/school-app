const Attendance = require("../models/Attendance");
const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const Exam = require("../models/Exam");
const ExamResult = require("../models/ExamResult");
const Fee = require("../models/Fee");
const Notification = require("../models/Notification");
const PeriodTemplate = require("../models/PeriodTemplate");
const PortalAssignment = require("../models/PortalAssignment");
const AssignmentSubmission = require("../models/AssignmentSubmission");
const SchoolSettings = require("../models/SchoolSettings");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const Subject = require("../models/Subject");
const TimetableEntry = require("../models/TimetableEntry");
const User = require("../models/User");
const { getPortalChildren, getPortalStudent } = require("../services/portalAccess");
const { getSchoolLogo } = require("./schoolSettingsController");
const { resolveSchoolBranding } = require("../services/schoolBranding");
const { validateEntityName } = require("../utils/contactValidation");
const { getReportAvailabilityMessage } = require("../services/examReportAvailability");
const { getTeacherScope } = require("../services/teacherScope");
const { getClassRecipients, queueAutomaticAlert } = require("../services/communication");
const { getDaysOff } = require("../services/calendarEvents");
const {
  createUserNotifications,
  getClassPortalRecipientIds,
} = require("../services/userNotifications");
const ParentStudentLink = require("../models/ParentStudentLink");
const { withTenantContext } = require("../plugins/tenantScope");
const fs = require("fs");
const path = require("path");
const {
  uploadDirectory: assignmentUploadDirectory,
  removeUploadedFile: removeUploadedAssignment,
} = require("../middleware/assignmentUpload");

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
    grossAmount: fee.grossAmount ?? fee.amount,
    concessionAmount: fee.concessionAmount || 0,
    currency: fee.currency,
    dueDate: fee.dueDate,
    paidAmount: paid,
    balance,
    status: balance <= 0 ? "paid" : dueDate && dueDate < today ? "overdue" : paid > 0 ? "partial" : "pending",
  };
};
const sendError = (res, error, fallback) =>
  res.status(error.status || 500).json({ success: false, message: error.message || fallback });

const attendanceFor = async (req, studentId, month, classId) => {
  const match = {
    ...scopeFor(req),
    "records.studentId": studentId,
    ...(month ? { date: new RegExp(`^${month}`) } : {}),
  };
  const rows = await Attendance.find(match)
    .select("date records")
    .sort({ date: -1 })
    .lean();
  const daysOff = rows.length
    ? await getDaysOff({
        organizationId: req.user.organizationId,
        branchId: req.user.branchId || null,
        academicYearId: req.academicYear._id,
        classId,
        fromDate: month ? `${month}-01` : rows[rows.length - 1].date,
        toDate: month
          ? `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, "0")}`
          : rows[0].date,
        includeEvents: req.user.moduleAvailability?.events === true,
      })
    : new Map();
  const records = [];
  rows.forEach((attendance) => {
    if (daysOff.has(attendance.date)) return;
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
const feeDueSummary = (fees) => {
  const outstanding = fees.filter((fee) => fee.balance > 0);
  return {
    feeDue: outstanding.reduce((sum, fee) => sum + fee.balance, 0),
    feeDueDate: outstanding[0]?.dueDate || null,
  };
};
exports.getFeeDueSummary = feeDueSummary;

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

const classAssignments = async (req, classId, studentId) => {
  const today = new Date().toISOString().slice(0, 10);
  const items = await PortalAssignment.find({
    ...scopeFor(req),
    classId,
  })
    .populate("subjectId", "name")
    .sort({ dueDate: 1 })
    .lean();
  const submissions = items.length
    ? await AssignmentSubmission.find({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      academicYearId: req.academicYear._id,
      studentId,
      assignmentId: { $in: items.map((item) => item._id) },
    }).lean()
    : [];
  const byAssignment = new Map(submissions.map((item) => [String(item.assignmentId), item]));
  return items.map((item) => ({
    ...item,
    status: item.status === "closed"
      ? "closed"
      : new Date(item.dueDate).toISOString().slice(0, 10) < today
        ? "overdue"
        : "active",
    submission: byAssignment.get(String(item._id)) || null,
    studentStatus: byAssignment.get(String(item._id))?.status || "pending",
  }));
};

const assignmentManagementFilter = async (req) => {
  if (req.user.role !== "teacher") return scopeFor(req);
  const scope = await getTeacherScope(req.user, req.academicYear._id);
  const classIds = [...new Set(scope.teachingMap.map((mapping) =>
    String(mapping.classId?._id || mapping.classId)))];
  return {
    ...scopeFor(req),
    createdBy: req.user.id,
    classId: { $in: classIds },
  };
};

const populatedAssignment = (id) => PortalAssignment.findById(id)
  .populate("classId", "className section")
  .populate("subjectId", "name")
  .populate("teacherId", "name")
  .populate("createdBy", "name")
  .lean();

const removeStoredAssignment = (filename) => {
  if (!filename || path.basename(filename) !== filename) return;
  fs.unlink(path.join(assignmentUploadDirectory, filename), (error) => {
    if (error && error.code !== "ENOENT") {
      console.error("Unable to remove assignment attachment:", error);
    }
  });
};

const assignmentClassSubject = async (req, classId, subjectId) => {
  const schoolClass = await Class.findById(classId);
  if (!schoolClass) {
    throw Object.assign(new Error("Class not found in the active branch"), { status: 404 });
  }
  const mappingFilter = {
    organizationId: req.user.organizationId,
    branchId: req.user.branchId || null,
    academicYearId: req.academicYear._id,
    classId: schoolClass._id,
    sectionId: schoolClass.section,
    subjectId,
    ...(req.user.role === "teacher" ? { teacherId: req.user.id } : {}),
  };
  if (req.user.role === "teacher") {
    const scope = await getTeacherScope(req.user, req.academicYear._id);
    const isMapped = scope.teachingMap.some((mapping) =>
      String(mapping.classId?._id || mapping.classId) === String(schoolClass._id) &&
      String(mapping.sectionId) === String(schoolClass.section) &&
      String(mapping.subjectId?._id || mapping.subjectId) === String(subjectId));
    if (!isMapped) {
      throw Object.assign(new Error(
        "You can only assign work to your mapped classes and subjects",
      ), { status: 403 });
    }
  }
  const mapping = await ClassSubject.findOne(mappingFilter);
  if (!mapping) {
    throw Object.assign(new Error(
      req.user.role === "teacher"
        ? "You can only assign work to your mapped classes and subjects"
        : "Select a subject assigned to this class",
    ), { status: req.user.role === "teacher" ? 403 : 400 });
  }
  return { schoolClass, mapping };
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
    const data = await withTenantContext({
      organizationId: req.user.organizationId,
      branchId: null,
      organizationWide: true,
    }, async () => {
      const user = await User.findById(req.user.id).select("name email role schoolId").lean();
      if (!user) return null;
      const studentIds = req.user.role === "student"
        ? await Student.find({ userId: req.user.id }).distinct("_id")
        : await ParentStudentLink.find({ parentUserId: req.user.id }).distinct("studentId");
      const students = await Student.find({
        _id: { $in: studentIds },
        status: "active",
        ...(req.query.studentId ? { _id: req.query.studentId } : {}),
      }).populate("userId", "name email").populate("classId", "className section").lean();
      return {
        user,
        children: students.map((student) => ({
          student,
          enrollment: {
            classId: student.classId,
            rollNumber: student.rollNumber,
          },
        })),
      };
    });
    if (!data) return res.status(404).json({ success: false, message: "Account not found" });
    const selected = data.children.find(({ student }) => String(student._id) === String(req.query.studentId));
    if (req.query.studentId && !selected) {
      return res.status(403).json({ success: false, message: "You do not have access to this student's records" });
    }
    return res.json({
      success: true,
      data: {
        account: { name: data.user.name, email: data.user.email, role: req.user.roleName },
        student: selected ? studentSummary(selected) : null,
        children: data.children.map(studentSummary),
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
      attendanceFor(req, owned.student._id, undefined, classId),
      feesFor(req, owned.student._id),
      classAssignments(req, classId, owned.student._id),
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
    const feeSummary = feeDueSummary(fees);
    return res.json({
      success: true,
      data: {
        student,
        attendance: attendance.summary,
        pendingAssignments: assignments.filter((item) =>
          item.studentStatus === "pending" && item.status !== "closed").length,
        ...feeSummary,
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
    const classId = owned.enrollment.classId?._id || owned.enrollment.classId;
    const data = await attendanceFor(req, owned.student._id, month, classId);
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
    const data = await classAssignments(req, classId, owned.student._id);
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load assignments");
  }
};

exports.getManagedAssignments = async (req, res) => {
  try {
    const filter = await assignmentManagementFilter(req);
    if (req.query.classId) {
      filter.$and = [
        { classId: filter.classId },
        { classId: req.query.classId },
      ];
      delete filter.classId;
    }
    const items = await PortalAssignment.find(filter)
      .populate("classId", "className section")
      .populate("subjectId", "name")
      .populate("teacherId", "name")
      .populate("createdBy", "name")
      .sort({ dueDate: 1, createdAt: -1 })
      .lean();
    const assignmentIds = items.map((item) => item._id);
    const classIds = [...new Set(items.map((item) => String(item.classId?._id || item.classId)))];
    const [submissionCounts, enrollmentStudentIds] = assignmentIds.length
      ? await Promise.all([
        AssignmentSubmission.aggregate([
          {
            $match: {
              organizationId: req.user.organizationId,
              branchId: req.user.branchId || null,
              academicYearId: req.academicYear._id,
              assignmentId: { $in: assignmentIds },
            },
          },
          { $group: { _id: "$assignmentId", count: { $sum: 1 } } },
        ]),
        Promise.all(classIds.map(async (classId) => ({
          classId,
          count: (await StudentEnrollment.distinct("studentId", {
            organizationId: req.user.organizationId,
            branchId: req.user.branchId || null,
            academicYearId: req.academicYear._id,
            classId,
            status: { $in: ["enrolled", "repeated", "promoted"] },
          })).filter((studentId) => studentId != null).length,
        }))),
      ])
      : [[], []];
    const submittedByAssignment = new Map(submissionCounts.map((item) => [String(item._id), item.count]));
    const totalByClass = new Map(enrollmentStudentIds.map((item) => [String(item.classId), item.count]));
    const today = new Date().toISOString().slice(0, 10);
    const data = items.map((item) => ({
      ...item,
      status: item.status === "closed"
        ? "closed"
        : new Date(item.dueDate).toISOString().slice(0, 10) < today
          ? "overdue"
          : "active",
      submittedCount: submittedByAssignment.get(String(item._id)) || 0,
      totalStudents: totalByClass.get(String(item.classId?._id || item.classId)) || 0,
    }));
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load classwork");
  }
};

exports.getAssignmentOptions = async (req, res) => {
  try {
    if (req.user.role === "teacher") {
      const { teachingMap } = await getTeacherScope(req.user, req.academicYear._id);
      return res.json({ success: true, data: teachingMap });
    }
    const mappings = await ClassSubject.find({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      academicYearId: req.academicYear._id,
      ...(req.user.role === "teacher" ? { teacherId: req.user.id } : {}),
    })
      .populate("classId", "className section")
      .populate("subjectId", "name")
      .sort({ classId: 1, subjectId: 1 })
      .lean();
    return res.json({ success: true, data: mappings });
  } catch (error) {
    return sendError(res, error, "Unable to load classwork options");
  }
};

exports.getManagedAssignmentAttachment = async (req, res) => {
  try {
    const assignment = await PortalAssignment.findOne({
      _id: req.params.id,
      ...(await assignmentManagementFilter(req)),
    }).select("attachment");
    if (!assignment?.attachment?.filename) {
      return res.status(404).json({ success: false, message: "Assignment attachment not found" });
    }
    if (path.basename(assignment.attachment.filename) !== assignment.attachment.filename) {
      return res.status(404).json({ success: false, message: "Assignment attachment not found" });
    }
    return res.download(
      path.join(assignmentUploadDirectory, assignment.attachment.filename),
      assignment.attachment.originalName,
    );
  } catch (error) {
    return sendError(res, error, "Unable to download assignment attachment");
  }
};

exports.getPortalAssignmentAttachment = async (req, res) => {
  try {
    const owned = await getPortalStudent(req, req.query.studentId);
    const assignment = await PortalAssignment.findOne({
      _id: req.params.id,
      ...scopeFor(req),
      classId: owned.enrollment.classId?._id || owned.enrollment.classId,
    }).select("attachment");
    if (!assignment?.attachment?.filename) {
      return res.status(404).json({ success: false, message: "Assignment attachment not found" });
    }
    if (path.basename(assignment.attachment.filename) !== assignment.attachment.filename) {
      return res.status(404).json({ success: false, message: "Assignment attachment not found" });
    }
    return res.download(
      path.join(assignmentUploadDirectory, assignment.attachment.filename),
      assignment.attachment.originalName,
    );
  } catch (error) {
    return sendError(res, error, "Unable to download assignment attachment");
  }
};

exports.createAssignment = async (req, res) => {
  let uploadedFileSaved = false;
  try {
    const titleError = validateEntityName(req.body.title, "Assignment title");
    if (titleError) {
      removeUploadedAssignment(req.file);
      return res.status(400).json({ success: false, message: titleError });
    }
    const classId = req.body.classId;
    const { schoolClass, mapping } = await assignmentClassSubject(req, classId, req.body.subjectId);
    const enrolledClass = await StudentEnrollment.exists({
      ...scopeFor(req),
      classId: schoolClass._id,
      status: { $in: ["enrolled", "repeated", "promoted"] },
    });
    if (!enrolledClass) {
      removeUploadedAssignment(req.file);
      return res.status(400).json({
        success: false,
        message: "Select a class with students enrolled in the active academic year",
      });
    }
    const subject = await Subject.findById(req.body.subjectId);
    if (!subject) {
      removeUploadedAssignment(req.file);
      return res.status(404).json({ success: false, message: "Subject not found" });
    }
    const assignment = await PortalAssignment.create({
      ...scopeFor(req),
      classId: schoolClass._id,
      subjectId: subject._id,
      teacherId: mapping.teacherId,
      title: req.body.title,
      description: req.body.description || "",
      dueDate: req.body.dueDate,
      allowLateSubmission: req.body.allowLateSubmission === "true" || req.body.allowLateSubmission === true,
      allowMarkAsDone: req.body.allowMarkAsDone === "true" || req.body.allowMarkAsDone === true,
      ...(req.body.maxMarks !== undefined && req.body.maxMarks !== ""
        ? { maxMarks: Number(req.body.maxMarks) }
        : {}),
      createdBy: req.user.id,
      ...(req.file && {
        attachment: {
          filename: req.file.filename,
          originalName: req.file.originalname,
          mimetype: req.file.mimetype,
          size: req.file.size,
        },
      }),
    });
    uploadedFileSaved = Boolean(req.file);
    const recipients = await getClassPortalRecipientIds({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
      academicYearId: req.academicYear._id,
      classId: schoolClass._id,
    });
    await createUserNotifications({
      recipientIds: recipients,
      category: "assignment",
      title: "New classwork",
      message: `${assignment.title} has been assigned${assignment.dueDate ? ` and is due ${new Date(assignment.dueDate).toLocaleDateString()}` : ""}.`,
      link: "/portal/assignments",
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
      io: req.app.get("io"),
    });
    try {
      const recipients = await getClassRecipients({
        organizationId: req.user.organizationId,
        branchId: req.user.branchId,
        academicYearId: req.academicYear._id,
        classId: schoolClass._id,
      });
      await queueAutomaticAlert({
        organizationId: req.user.organizationId,
        branchId: req.user.branchId,
        academicYearId: req.academicYear._id,
        key: "classwork_posted",
        alertKey: `classwork-posted:${assignment._id}`,
        recipients,
        title: "New classwork",
        variables: { className: `${schoolClass.className}${schoolClass.section ? `-${schoolClass.section}` : ""}` },
        externalOnly: true,
        io: req.app.get("io"),
      });
    } catch (error) {
      console.error("Unable to queue classwork communication alert:", error.message);
    }
    return res.status(201).json({ success: true, data: await populatedAssignment(assignment._id) });
  } catch (error) {
    if (!uploadedFileSaved) removeUploadedAssignment(req.file);
    return sendError(res, error, "Unable to create assignment");
  }
};

exports.updateAssignment = async (req, res) => {
  let uploadedFileSaved = false;
  try {
    const titleError = validateEntityName(req.body.title, "Assignment title");
    if (titleError) {
      removeUploadedAssignment(req.file);
      return res.status(400).json({ success: false, message: titleError });
    }
    const filter = {
      _id: req.params.id,
      ...scopeFor(req),
      ...(req.user.role === "teacher" ? { createdBy: req.user.id } : {}),
    };
    const assignment = await PortalAssignment.findOne(filter);
    if (!assignment) {
      removeUploadedAssignment(req.file);
      return res.status(404).json({ success: false, message: "Classwork not found" });
    }
    const { schoolClass, mapping } = await assignmentClassSubject(req, req.body.classId, req.body.subjectId);
    const enrolledClass = await StudentEnrollment.exists({
      ...scopeFor(req),
      classId: schoolClass._id,
      status: { $in: ["enrolled", "repeated", "promoted"] },
    });
    if (!enrolledClass) {
      removeUploadedAssignment(req.file);
      return res.status(400).json({ success: false, message: "Select a class with students enrolled in the active academic year" });
    }
    const previousFilename = assignment.attachment?.filename;
    assignment.classId = schoolClass._id;
    assignment.subjectId = req.body.subjectId;
    assignment.teacherId = mapping.teacherId;
    assignment.title = req.body.title;
    assignment.description = req.body.description || "";
    assignment.dueDate = req.body.dueDate;
    assignment.allowLateSubmission = req.body.allowLateSubmission === "true" || req.body.allowLateSubmission === true;
    assignment.allowMarkAsDone = req.body.allowMarkAsDone === "true" || req.body.allowMarkAsDone === true;
    assignment.maxMarks = req.body.maxMarks !== undefined && req.body.maxMarks !== ""
      ? Number(req.body.maxMarks)
      : undefined;
    if (req.file) {
      assignment.attachment = {
        filename: req.file.filename,
        originalName: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size,
      };
    } else if (req.body.removeAttachment === "true") {
      assignment.attachment = undefined;
    }
    await assignment.save();
    uploadedFileSaved = Boolean(req.file);
    if ((req.file || req.body.removeAttachment === "true") && previousFilename) {
      removeStoredAssignment(previousFilename);
    }
    return res.json({ success: true, data: await populatedAssignment(assignment._id) });
  } catch (error) {
    if (!uploadedFileSaved) removeUploadedAssignment(req.file);
    return sendError(res, error, "Unable to update classwork");
  }
};

exports.deleteAssignment = async (req, res) => {
  try {
    const assignment = await PortalAssignment.findOne({
      _id: req.params.id,
      ...scopeFor(req),
      ...(req.user.role === "teacher" ? { createdBy: req.user.id } : {}),
    });
    if (!assignment) {
      return res.status(404).json({ success: false, message: "Classwork not found" });
    }
    const filename = assignment.attachment?.filename;
    const submissionScope = {
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      academicYearId: req.academicYear._id,
      assignmentId: assignment._id,
    };
    const submissions = await AssignmentSubmission.find(submissionScope)
      .select("attachments.filename")
      .lean();
    await assignment.deleteOne();
    await AssignmentSubmission.deleteMany(submissionScope);
    removeStoredAssignment(filename);
    submissions.forEach((submission) => {
      submission.attachments?.forEach((attachment) => removeStoredAssignment(attachment.filename));
    });
    return res.json({ success: true, message: "Classwork deleted" });
  } catch (error) {
    return sendError(res, error, "Unable to delete classwork");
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
    })
      .populate("examTypeId", "name")
      .lean();
    if (!exam) return res.status(404).json({ success: false, message: "Exam not found" });
    if (exam.status !== "published") {
      return res.status(409).json({ success: false, message: "Exam is not published" });
    }
    const unavailableMessage = await getReportAvailabilityMessage({
      scope: scopeFor(req),
      exam,
      studentId: owned.student._id,
    });
    if (unavailableMessage) {
      return res.status(409).json({ success: false, message: unavailableMessage });
    }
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

