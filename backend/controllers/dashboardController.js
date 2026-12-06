const mongoose = require("mongoose");
const Attendance = require("../models/Attendance");
const Class = require("../models/Class");
const Fee = require("../models/Fee");
const Notification = require("../models/Notification");
const PortalAssignment = require("../models/PortalAssignment");
const SchoolSettings = require("../models/SchoolSettings");
const Student = require("../models/Student");
const User = require("../models/User");
const StudentEnrollment = require("../models/StudentEnrollment");
const { getTeacherScope } = require("../services/teacherScope");

exports.getAdminDashboard = async (req, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [
      students,
      teachers,
      classes,
      attendanceSessionsToday,
      attendanceTotals,
      feeTotals,
      recentAttendance,
      notifications,
      schoolSettings,
    ] = await Promise.all([
      StudentEnrollment.aggregate([
        {
          $match: {
            academicYearId: req.academicYear._id,
            status: { $in: ["enrolled", "repeated"] },
          },
        },
        {
          $lookup: {
            from: Student.collection.name,
            localField: "studentId",
            foreignField: "_id",
            as: "student",
          },
        },
        { $match: { "student.status": "active" } },
        { $count: "total" },
      ]),
      User.countDocuments({ role: "teacher", status: "active" }),
      Class.countDocuments(),
      Attendance.countDocuments({ date: today, academicYearId: req.academicYear._id }),
      Attendance.aggregate([
        { $match: { date: today, academicYearId: req.academicYear._id } },
        { $unwind: "$records" },
        {
          $group: {
            _id: null,
            present: {
              $sum: { $cond: [{ $eq: ["$records.status", "present"] }, 1, 0] },
            },
            absent: {
              $sum: { $cond: [{ $eq: ["$records.status", "absent"] }, 1, 0] },
            },
          },
        },
      ]),
      Fee.aggregate([
        { $match: { academicYearId: req.academicYear._id } },
        {
          $project: {
            amount: 1,
            currency: 1,
            grossAmount: { $ifNull: ["$grossAmount", "$amount"] },
            concessionAmount: { $ifNull: ["$concessionAmount", 0] },
            paid: { $sum: "$payments.amount" },
          },
        },
        {
          $group: {
            _id: "$currency",
            billed: { $sum: "$amount" },
            grossBilled: { $sum: "$grossAmount" },
            concessions: { $sum: "$concessionAmount" },
            collected: { $sum: "$paid" },
            outstanding: {
              $sum: {
                $max: [{ $subtract: ["$amount", "$paid"] }, 0],
              },
            },
          },
        },
      ]),
      Attendance.find({ date: { $lte: today }, academicYearId: req.academicYear._id })
        .populate("classId", "className section")
        .populate("subjectId", "name")
        .sort({ date: -1, createdAt: -1 })
        .limit(5),
      Notification.find()
        .populate("sender", "name")
        .sort({ createdAt: -1 })
        .limit(5)
        .select("title message sender createdAt"),
      SchoolSettings.findOne({ key: "school" }).select("schoolName").lean(),
    ]);
    const attendance = attendanceTotals[0] || { present: 0, absent: 0 };

    return res.json({
      success: true,
      data: {
        today,
        academicYear: req.academicYear,
        schoolName: schoolSettings?.schoolName || "",
        summary: {
          students: students[0]?.total || 0,
          teachers,
          classes,
          attendanceSessionsToday,
          presentToday: attendance.present,
          absentToday: attendance.absent,
        },
        feeTotals: feeTotals.map((fee) => ({
          currency: fee._id || "INR",
          billed: fee.billed,
          grossBilled: fee.grossBilled,
          concessions: fee.concessions,
          collected: fee.collected,
          outstanding: fee.outstanding,
        })),
        recentAttendance: recentAttendance.map((record) => ({
          _id: record._id,
          date: record.date,
          className: record.classId
            ? `${record.classId.className} - ${record.classId.section}`
            : "Class unavailable",
          subject: record.subjectId?.name || "Subject unavailable",
          present: (record.records || []).filter(
            (item) => item.status === "present",
          ).length,
          absent: (record.records || []).filter(
            (item) => item.status === "absent",
          ).length,
        })),
        notifications: notifications.map((notification) => ({
          _id: notification._id,
          title: notification.title,
          message: notification.message,
          sender: notification.sender?.name || "School",
          createdAt: notification.createdAt,
        })),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getTeacherDashboard = async (req, res) => {
  try {
    const [teacher, scope, notifications, unreadNotifications] = await Promise.all([
      User.findById(req.user.id).select("name email teacherProfile status"),
      getTeacherScope(req.user, req.academicYear._id),
      Notification.find({ recipients: req.user.id })
        .sort({ createdAt: -1 })
        .limit(5)
        .select("title message createdAt readBy"),
      Notification.countDocuments({
        recipients: req.user.id,
        readBy: { $ne: req.user.id },
      }),
    ]);
    const classTeacherIds = new Set(scope.classTeacherOf.map((item) => item._id.toString()));
    const classMap = new Map();
    scope.teachingMap.forEach((mapping) => {
      if (mapping.classId) {
        classMap.set(mapping.classId._id.toString(), mapping.classId);
      }
    });
    scope.classTeacherOf.forEach((schoolClass) => {
      classMap.set(schoolClass._id.toString(), schoolClass);
    });
    const classIds = [...classMap.keys()];
    const today = new Date().toISOString().slice(0, 10);
    const classObjectIds = classIds.map((id) => new mongoose.Types.ObjectId(id));
    const classTeacherObjectIds = [...classTeacherIds].map((id) => new mongoose.Types.ObjectId(id));
    const activeEnrollmentFilter = {
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      academicYearId: req.academicYear._id,
      classId: { $in: classObjectIds },
      status: { $in: ["enrolled", "repeated", "promoted"] },
    };
    const [studentCounts, attendanceToday, recentAttendance, classworkDue] =
      classIds.length === 0
        ? [[], [], [], []]
        : await Promise.all([
            StudentEnrollment.aggregate([
              { $match: activeEnrollmentFilter },
              {
                $lookup: {
                  from: Student.collection.name,
                  localField: "studentId",
                  foreignField: "_id",
                  as: "student",
                },
              },
              { $unwind: "$student" },
              { $match: { "student.status": { $ne: "inactive" } } },
              { $group: { _id: "$classId", count: { $sum: 1 } } },
            ]),
            classTeacherObjectIds.length
              ? Attendance.distinct("classId", {
                  classId: { $in: classTeacherObjectIds },
                  date: today,
                  academicYearId: req.academicYear._id,
                })
              : [],
            Attendance.find({
              classId: { $in: classObjectIds },
              academicYearId: req.academicYear._id,
            })
              .populate("classId", "className section")
              .populate("subjectId", "name")
              .sort({ date: -1 })
              .limit(5),
            PortalAssignment.find({
              organizationId: req.user.organizationId,
              branchId: req.user.branchId || null,
              academicYearId: req.academicYear._id,
              classId: { $in: classObjectIds },
              dueDate: { $lte: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
            })
              .populate("classId", "className section")
              .populate("subjectId", "name")
              .sort({ dueDate: 1 })
              .limit(10)
              .lean(),
          ]);
    const attendanceClassIds = new Set(attendanceToday.map((id) => id.toString()));
    const assignments = scope.teachingMap.map((mapping) => ({
      _id: mapping._id,
      classId: mapping.classId,
      subjectId: mapping.subjectId,
      createdAt: mapping.createdAt,
    }));
    const countByClass = new Map(
      studentCounts.map((item) => [item._id.toString(), item.count]),
    );
    const classes = [...classMap.values()].map((schoolClass) => ({
      _id: schoolClass._id,
      className: schoolClass.className,
      section: schoolClass.section,
      isClassTeacher: classTeacherIds.has(schoolClass._id.toString()),
      studentCount: countByClass.get(schoolClass._id.toString()) || 0,
      attendanceMarked: attendanceClassIds.has(schoolClass._id.toString()),
    }));
    const activeStudentCount = await Student.countDocuments({
      _id: { $in: scope.allowedStudentIds },
      status: { $ne: "inactive" },
    });

    return res.json({
      success: true,
      data: {
        teacher,
        today,
        academicYear: req.academicYear,
        summary: {
          classes: classes.length,
          students: activeStudentCount,
          assignments: assignments.length,
          attendanceMarked: attendanceToday.length,
          attendancePending: [...classTeacherIds].filter((id) => !attendanceClassIds.has(id)).length,
          unreadNotifications,
        },
        classes,
        assignments: assignments.map((assignment) => ({
          _id: assignment._id,
          title: assignment.subjectId?.name || "Teaching assignment",
          description: "",
          className: assignment.classId
            ? `${assignment.classId.className} - ${assignment.classId.section}`
            : "Class not set",
          subject: assignment.subjectId?.name || "Subject not set",
          createdAt: assignment.createdAt,
        })),
        classworkDue: classworkDue.map((assignment) => ({
          _id: assignment._id,
          title: assignment.title,
          className: assignment.classId
            ? `${assignment.classId.className} - ${assignment.classId.section}`
            : "Class",
          subject: assignment.subjectId?.name || "Subject",
          dueDate: assignment.dueDate,
          status: new Date(assignment.dueDate).toISOString().slice(0, 10) < today
            ? "overdue"
            : "upcoming",
        })),
        recentAttendance: recentAttendance.map((attendance) => ({
          _id: attendance._id,
          date: attendance.date,
          className: attendance.classId
            ? `${attendance.classId.className} - ${attendance.classId.section}`
            : "Class",
          subject: attendance.subjectId?.name || "Subject",
          present: attendance.records.filter(
            (record) => record.status === "present",
          ).length,
          absent: attendance.records.filter(
            (record) => record.status === "absent",
          ).length,
        })),
        notifications: notifications.map((notification) => ({
          _id: notification._id,
          title: notification.title,
          message: notification.message,
          createdAt: notification.createdAt,
          read: notification.readBy.some(
            (id) => id.toString() === req.user.id,
          ),
        })),
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
