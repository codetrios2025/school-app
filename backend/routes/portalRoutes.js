const express = require("express");
const { body, param, query, validationResult } = require("express-validator");
const {
  createAssignment,
  deleteAssignment,
  getManagedAssignmentAttachment,
  getManagedAssignments,
  getAssignmentOptions,
  getAssignments,
  getPortalAssignmentAttachment,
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
  updateAssignment,
} = require("../controllers/portalController");
const {
  closeAssignment,
  getAssignmentSubmissions,
  getStudentAssignmentSubmission,
  getStudentSubmissionAttachment,
  getTeacherSubmissionAttachment,
  reviewAssignmentSubmission,
  submitAssignment,
} = require("../controllers/assignmentSubmissionController");
const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const assignmentUpload = require("../middleware/assignmentUpload");
const validate = require("../middleware/validate");

const router = express.Router();
const validateAssignment = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    assignmentUpload.removeUploadedFile(req.file);
    return res.status(400).json({ success: false, errors: errors.array() });
  }
  return next();
};
const portalRead = [
  protect,
  authorize("portal", "view", { legacyRoles: ["student", "parent"] }),
  resolveAcademicYear,
];
const portalProfile = [
  protect,
  authorize("profile", "view", { legacyRoles: ["student", "parent"] }),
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
router.get("/profile", ...portalProfile, studentIdValidator, validate, getProfile);
router.get("/dashboard", ...portalRead, studentIdValidator, validate, getDashboard);
router.get(
  "/attendance",
  ...portalRead,
  [studentIdValidator, monthValidator],
  validate,
  getAttendance,
);
router.get("/timetable", ...portalRead, studentIdValidator, validate, getTimetable);
router.get(
  "/assignments/options",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getAssignmentOptions,
);
router.get(
  "/assignments/manage",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getManagedAssignments,
);
router.get(
  "/assignments/manage/:id/submissions",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  param("id").isMongoId().withMessage("Invalid assignment ID"),
  validate,
  getAssignmentSubmissions,
);
router.get(
  "/assignments/manage/:id/submissions/:studentId/attachment/:filename",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  [
    param("id").isMongoId().withMessage("Invalid assignment ID"),
    param("studentId").isMongoId().withMessage("Invalid student ID"),
  ],
  validate,
  getTeacherSubmissionAttachment,
);
router.put(
  "/assignments/manage/:id/submissions/:studentId/review",
  protect,
  authorize("assignments", "edit", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  [
    param("id").isMongoId().withMessage("Invalid assignment ID"),
    param("studentId").isMongoId().withMessage("Invalid student ID"),
  ],
  validate,
  reviewAssignmentSubmission,
);
router.patch(
  "/assignments/manage/:id/close",
  protect,
  authorize("assignments", "edit", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  param("id").isMongoId().withMessage("Invalid assignment ID"),
  validate,
  closeAssignment,
);
router.get(
  "/assignments/manage/:id/attachment",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  param("id").isMongoId().withMessage("Invalid assignment ID"),
  validate,
  getManagedAssignmentAttachment,
);
router.get("/assignments", ...portalRead, studentIdValidator, validate, getAssignments);
router.get(
  "/assignments/:id",
  ...portalRead,
  [param("id").isMongoId().withMessage("Invalid assignment ID"), studentIdValidator],
  validate,
  getStudentAssignmentSubmission,
);
router.post(
  "/assignments/:id/submissions",
  ...portalRead,
  requireWritableAcademicYear,
  assignmentUpload,
  [param("id").isMongoId().withMessage("Invalid assignment ID"), studentIdValidator],
  validateAssignment,
  submitAssignment,
);
router.get(
  "/assignments/:id/submissions/:submissionId/attachment/:filename",
  ...portalRead,
  [
    param("id").isMongoId().withMessage("Invalid assignment ID"),
    param("submissionId").isMongoId().withMessage("Invalid submission ID"),
    studentIdValidator,
  ],
  validate,
  getStudentSubmissionAttachment,
);
router.get(
  "/assignments/options",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getAssignmentOptions,
);
router.get(
  "/assignments/manage",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getManagedAssignments,
);
router.get(
  "/assignments/manage/:id/submissions",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  param("id").isMongoId().withMessage("Invalid assignment ID"),
  validate,
  getAssignmentSubmissions,
);
router.get(
  "/assignments/manage/:id/submissions/:studentId/attachment/:filename",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  [
    param("id").isMongoId().withMessage("Invalid assignment ID"),
    param("studentId").isMongoId().withMessage("Invalid student ID"),
  ],
  validate,
  getTeacherSubmissionAttachment,
);
router.put(
  "/assignments/manage/:id/submissions/:studentId/review",
  protect,
  authorize("assignments", "edit", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  [
    param("id").isMongoId().withMessage("Invalid assignment ID"),
    param("studentId").isMongoId().withMessage("Invalid student ID"),
  ],
  validate,
  reviewAssignmentSubmission,
);
router.patch(
  "/assignments/manage/:id/close",
  protect,
  authorize("assignments", "edit", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  param("id").isMongoId().withMessage("Invalid assignment ID"),
  validate,
  closeAssignment,
);
router.get(
  "/assignments/manage/:id/attachment",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  param("id").isMongoId().withMessage("Invalid assignment ID"),
  validate,
  getManagedAssignmentAttachment,
);
router.get(
  "/assignments/:id/attachment",
  ...portalRead,
  [param("id").isMongoId().withMessage("Invalid assignment ID"), studentIdValidator],
  validate,
  getPortalAssignmentAttachment,
);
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
  assignmentUpload,
  [
    body("classId").isMongoId().withMessage("Select a valid class"),
    body("subjectId").isMongoId().withMessage("Select a valid subject"),
    body("title").trim().isLength({ min: 2, max: 160 }),
    body("description").optional({ checkFalsy: true }).trim().isLength({ max: 4000 }),
    body("dueDate").isISO8601().withMessage("Enter a valid due date"),
    body("allowLateSubmission").optional().isBoolean({ strict: false }),
    body("allowMarkAsDone").optional().isBoolean({ strict: false }),
    body("maxMarks").optional({ checkFalsy: true }).isFloat({ min: 0 }),
  ],
  validateAssignment,
  createAssignment,
);
router.put(
  "/assignments/:id",
  protect,
  authorize("assignments", "edit", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  assignmentUpload,
  [
    param("id").isMongoId().withMessage("Invalid assignment ID"),
    body("classId").isMongoId().withMessage("Select a valid class"),
    body("subjectId").isMongoId().withMessage("Select a valid subject"),
    body("title").trim().isLength({ min: 2, max: 160 }),
    body("description").optional({ checkFalsy: true }).trim().isLength({ max: 4000 }),
    body("dueDate").isISO8601().withMessage("Enter a valid due date"),
    body("allowLateSubmission").optional().isBoolean({ strict: false }),
    body("allowMarkAsDone").optional().isBoolean({ strict: false }),
    body("maxMarks").optional({ checkFalsy: true }).isFloat({ min: 0 }),
    body("removeAttachment").optional().isIn(["true", "false"]),
  ],
  validateAssignment,
  updateAssignment,
);
router.delete(
  "/assignments/:id",
  protect,
  authorize("assignments", "delete", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  param("id").isMongoId().withMessage("Invalid assignment ID"),
  validate,
  deleteAssignment,
);

module.exports = router;
