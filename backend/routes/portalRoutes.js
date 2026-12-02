const express = require("express");
const { body, param, query } = require("express-validator");
const {
  createAssignment,
  getAssignments,
  getAttendance,
  getCalendar,
  getChildren,
  getDashboard,
  getFees,
  getIdentity,
  getNotifications,
  getProfile,
  getReportCard,
  getResults,
  getSchoolLogo,
  getTimetable,
} = require("../controllers/portalController");
const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");

const router = express.Router();
const portalRead = [
  protect,
  authorize("portal", "view", { legacyRoles: ["student", "parent"] }),
  resolveAcademicYear,
];
const monthValidator = query("month")
  .optional()
  .matches(/^\d{4}-\d{2}$/)
  .withMessage("Month must use YYYY-MM");
const studentIdValidator = query("studentId")
  .optional()
  .isMongoId()
  .withMessage("Invalid student ID");

router.get("/children", ...portalRead, getChildren);
router.get("/identity", ...portalRead, getIdentity);
router.get("/logo", ...portalRead, getSchoolLogo);
router.get("/profile", ...portalRead, studentIdValidator, validate, getProfile);
router.get("/dashboard", ...portalRead, studentIdValidator, validate, getDashboard);
router.get(
  "/attendance",
  ...portalRead,
  [studentIdValidator, monthValidator],
  validate,
  getAttendance,
);
router.get("/timetable", ...portalRead, studentIdValidator, validate, getTimetable);
router.get("/assignments", ...portalRead, studentIdValidator, validate, getAssignments);
router.get("/results", ...portalRead, studentIdValidator, validate, getResults);
router.get(
  "/results/:examId/report-card",
  ...portalRead,
  [param("examId").isMongoId().withMessage("Invalid exam ID"), studentIdValidator],
  validate,
  getReportCard,
);
router.get("/fees", ...portalRead, studentIdValidator, validate, getFees);
router.get("/notifications", ...portalRead, studentIdValidator, validate, getNotifications);
router.get("/calendar", ...portalRead, studentIdValidator, validate, getCalendar);
router.post(
  "/assignments",
  protect,
  authorize("assignments", "create", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  [
    body("classId").isMongoId().withMessage("Select a valid class"),
    body("subjectId").isMongoId().withMessage("Select a valid subject"),
    body("title").trim().isLength({ min: 2, max: 160 }),
    body("description").optional({ checkFalsy: true }).trim().isLength({ max: 4000 }),
    body("dueDate").isISO8601().withMessage("Enter a valid due date"),
  ],
  validate,
  createAssignment,
);

module.exports = router;
