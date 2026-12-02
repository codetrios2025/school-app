const express = require("express");
const router = express.Router();

const {
  markAttendance,
  getAttendanceClasses,
  getStudentsByClass,
  getAttendanceByDate,
  getAttendanceByClassDate,
  getMyAttendance,
  getClassReport,
  getNotificationSettings,
  updateNotificationSettings,
} = require("../controllers/attendanceController");

const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");

// ➕ Mark Attendance (Teacher/Admin)
router.post(
  "/",
  protect,
  authorize("attendance", "create", {
    requireAll: [{ module: "attendance", action: "edit" }],
  }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  markAttendance,
);

router.get(
  "/settings/notifications",
  protect,
  authorize("attendance", "view", { legacyRoles: ["admin"] }),
  getNotificationSettings,
);
router.put(
  "/settings/notifications",
  protect,
  authorize("attendance", "edit", { legacyRoles: ["admin"] }),
  updateNotificationSettings,
);
router.get(
  "/classes",
  protect,
  authorize("attendance", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getAttendanceClasses,
);
router.get(
  "/students/:classId",
  protect,
  authorize("attendance", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getStudentsByClass,
);
router.get(
  "/my",
  protect,
  authorize("portal", "view", { legacyRoles: ["student", "parent"] }),
  resolveAcademicYear,
  getMyAttendance,
);
router.get(
  "/report",
  protect,
  authorize("attendance_reports", "view", {
    legacyRoles: ["admin", "teacher"],
  }),
  resolveAcademicYear,
  getClassReport,
);
router.get(
  "/by-date",
  protect,
  authorize("attendance", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getAttendanceByClassDate,
);
router.get(
  "/",
  protect,
  authorize("attendance", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getAttendanceByDate,
);

module.exports = router;
