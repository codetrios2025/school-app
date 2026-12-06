const express = require("express");
const router = express.Router();

const {
  createStudent,
  createPortalAccounts,
  deleteStudent,
  downloadStudentFile,
  getStudent,
  getStudents,
  importStudents,
  updateStudent,
  updateStudentStatus,
  resetPortalPassword,
} = require("../controllers/studentController");
const studentUpload = require("../middleware/studentUpload");
const { parseStudentData } = require("../middleware/studentUpload");
const validate = require("../middleware/validate");
const { protect, authorize } = require("../middleware/authMiddleware");
const {
  getStudentsValidator,
  studentValidator,
} = require("../validators/studentValidator");
const { body, param, validationResult } = require("express-validator");
const { removeUploadedFiles } = require("../middleware/studentUpload");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const { enforcePlanLimit } = require("../middleware/planLimits");

router.post(
  "/portal-accounts",
  protect,
  authorize("students", "create", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  [
    body("classId").isMongoId().withMessage("Select a valid class"),
    body("studentIds")
      .optional()
      .isArray({ min: 1, max: 100 })
      .withMessage("Select between 1 and 100 students"),
    body("studentIds.*")
      .if(body("studentIds").exists())
      .isMongoId()
      .withMessage("A selected student ID is invalid"),
  ],
  validate,
  createPortalAccounts,
);
router.post(
  "/:id/portal/reset-password",
  protect,
  authorize("students", "edit", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  [
    param("id").isMongoId().withMessage("Invalid student ID"),
    body("accountType").isIn(["student", "parent"]).withMessage("Select a student or parent account"),
  ],
  validate,
  resetPortalPassword,
);

const validateStudentRequest = (req, res, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();

  removeUploadedFiles(req.files);
  return res.status(400).json({
    success: false,
    errors: errors.array(),
  });
};

router.get(
  "/",
  protect,
  authorize("students", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  getStudentsValidator,
  validate,
  getStudents,
);
router.post(
  "/import",
  protect,
  authorize("students", "create", {
    requireAll: [{ module: "students", action: "edit" }],
  }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  enforcePlanLimit("students"),
  importStudents,
);
router.get(
  "/:id/files/:fileId",
  protect,
  authorize("students", "view", { legacyRoles: ["admin", "teacher"] }),
  [
    param("id").isMongoId().withMessage("Invalid student ID"),
    param("fileId")
      .custom((value) => value === "photo" || /^[a-f\d]{24}$/i.test(value))
      .withMessage("Invalid file ID"),
  ],
  validate,
  downloadStudentFile,
);
router.get(
  "/:id",
  protect,
  authorize("students", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  [param("id").isMongoId().withMessage("Invalid student ID")],
  validate,
  getStudent,
);
router.post(
  "/",
  protect,
  authorize("students", "create"),
  enforcePlanLimit("students"),
  resolveAcademicYear,
  requireWritableAcademicYear,
  studentUpload,
  parseStudentData,
  studentValidator,
  validateStudentRequest,
  createStudent,
);
router.put(
  "/:id",
  protect,
  authorize("students", "edit"),
  resolveAcademicYear,
  requireWritableAcademicYear,
  studentUpload,
  parseStudentData,
  studentValidator,
  validateStudentRequest,
  updateStudent,
);
router.patch(
  "/:id/status",
  protect,
  authorize("students", "edit"),
  resolveAcademicYear,
  requireWritableAcademicYear,
  [
    param("id").isMongoId().withMessage("Invalid student ID"),
    body("status")
      .isIn(["active", "inactive"])
      .withMessage("Status must be active or inactive"),
  ],
  validate,
  updateStudentStatus,
);
router.delete(
  "/:id",
  protect,
  authorize("students", "delete"),
  resolveAcademicYear,
  requireWritableAcademicYear,
  [param("id").isMongoId().withMessage("Invalid student ID")],
  validate,
  deleteStudent,
);

module.exports = router;
