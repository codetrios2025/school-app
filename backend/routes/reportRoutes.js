const express = require("express");
const router = express.Router();

const {
  getStudentReport,
} = require("../controllers/reportController");
const { getClassReport } = require("../controllers/attendanceController");

const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear } = require("../middleware/academicYear");

router.get(
  "/class",
  protect,
  authorize("attendance_reports", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getClassReport,
);
router.get(
  "/student",
  protect,
  authorize("attendance_reports", "view"),
  resolveAcademicYear,
  getStudentReport,
);

module.exports = router;
