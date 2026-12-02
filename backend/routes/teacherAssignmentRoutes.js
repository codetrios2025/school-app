const express = require("express");
const router = express.Router();

const {
  createAssignment,
  getAssignments,
  deleteAssignment,
  updateAssignment,
} = require("../controllers/teacherAssignmentController");

const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const {
  createTeacherAssignmentValidator,
  teacherAssignmentListValidator,
  teacherAssignmentIdValidator,
  updateTeacherAssignmentValidator,
} = require("../validators/teacherAssignmentValidator");

router.post(
  "/",
  protect,
  authorize("assignments", "create", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  createTeacherAssignmentValidator,
  validate,
  createAssignment,
);
router.get(
  "/",
  protect,
  authorize("assignments", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  teacherAssignmentListValidator,
  validate,
  getAssignments,
);
router.put(
  "/:id",
  protect,
  authorize("assignments", "edit", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  updateTeacherAssignmentValidator,
  validate,
  updateAssignment,
);
router.delete(
  "/:id",
  protect,
  authorize("assignments", "delete", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  teacherAssignmentIdValidator,
  validate,
  deleteAssignment,
);

module.exports = router;
