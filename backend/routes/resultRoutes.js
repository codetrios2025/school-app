const express = require("express");
const { calculateResults, getClassReportCards, getClassResults, getMyReportCards, getStudentReportCard } = require("../controllers/resultController");
const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const { param, query } = require("express-validator");
const { getSchoolLogo } = require("../controllers/schoolSettingsController");

const router = express.Router();
router.get(
  "/school-logo",
  protect,
  authorize("results", "view"),
  getSchoolLogo,
);
router.post(
  "/exams/:examId/calculate",
  protect,
  authorize("results", "edit", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  param("examId").isMongoId(),
  validate,
  calculateResults,
);
router.get(
  "/class/export",
  protect,
  authorize("results", "export", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  query("classId").isMongoId(),
  query("examId").isMongoId(),
  validate,
  getClassResults,
);
router.get(
  "/class",
  protect,
  authorize("results", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  query("classId").isMongoId(),
  query("examId").isMongoId(),
  validate,
  getClassResults,
);
router.get(
  "/class/:classId/report-cards",
  protect,
  authorize("results", "export", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  param("classId").isMongoId(),
  query("examId").optional().isMongoId(),
  validate,
  getClassReportCards,
);
router.get(
  "/my-report-cards",
  protect,
  authorize("portal", "view", { legacyRoles: ["student", "parent"] }),
  resolveAcademicYear,
  getMyReportCards,
);
router.get(
  "/student/:studentId/report-card",
  protect,
  authorize("results", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  param("studentId").isMongoId(),
  query("examId").optional().isMongoId(),
  validate,
  getStudentReportCard,
);

module.exports = router;
