const express = require("express");
const router = express.Router();

const {
  createClass,
  getClasses,
  updateClass,
  deleteClass,
  updateClassTeacher,
  listClassSubjects,
  listMyClassSubjects,
  createClassSubject,
  updateClassSubject,
  deleteClassSubject,
} = require("../controllers/classController");
const { listTimetableClasses } = require("../controllers/timetableController");

const validate = require("../middleware/validate");
const { classValidator } = require("../validators/classValidator");
const { protect, authorize } = require("../middleware/authMiddleware");
const { param, body } = require("express-validator");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validateClassSubject = [
  body("subjectId").isMongoId().withMessage("Select a valid subject"),
  body("teacherId").isMongoId().withMessage("Select a valid teacher"),
  body("periodsPerWeek").optional({ nullable: true, checkFalsy: true }).isInt({ min: 1, max: 60 })
    .withMessage("Periods per week must be between 1 and 60"),
];

router.get(
  "/my-subjects",
  protect,
  authorize("timetable", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  listMyClassSubjects,
);
router.get(
  "/timetable-options",
  protect,
  authorize("timetable", "view"),
  resolveAcademicYear,
  listTimetableClasses,
);
router.get(
  "/:id/subjects",
  protect,
  authorize("timetable", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
  param("id").isMongoId().withMessage("Invalid class ID"),
  validate,
  listClassSubjects,
);
router.post(
  "/:id/subjects",
  protect,
  authorize("classes", "edit"),
  resolveAcademicYear,
  requireWritableAcademicYear,
  [param("id").isMongoId().withMessage("Invalid class ID"), ...validateClassSubject],
  validate,
  createClassSubject,
);
router.put(
  "/:id/subjects/:mappingId",
  protect,
  authorize("classes", "edit"),
  resolveAcademicYear,
  requireWritableAcademicYear,
  [
    param("id").isMongoId().withMessage("Invalid class ID"),
    param("mappingId").isMongoId().withMessage("Invalid class subject ID"),
    ...validateClassSubject,
  ],
  validate,
  updateClassSubject,
);
router.delete(
  "/:id/subjects/:mappingId",
  protect,
  authorize("classes", "edit"),
  resolveAcademicYear,
  requireWritableAcademicYear,
  [
    param("id").isMongoId().withMessage("Invalid class ID"),
    param("mappingId").isMongoId().withMessage("Invalid class subject ID"),
  ],
  validate,
  deleteClassSubject,
);

router.post(
  "/",
  protect,
  authorize("classes", "create"),
  classValidator,
  validate,
  createClass,
);
router.get("/", protect, authorize("classes", "view"), getClasses);
router.patch(
  "/:id/class-teacher",
  protect,
  authorize("classes", "edit"),
  [
    param("id").isMongoId().withMessage("Invalid class ID"),
    body("teacherId")
      .optional({ nullable: true, checkFalsy: true })
      .isMongoId()
      .withMessage("Invalid teacher ID"),
  ],
  validate,
  updateClassTeacher,
);
router.put("/:id", protect, authorize("classes", "edit"), updateClass);
router.delete("/:id", protect, authorize("classes", "delete"), deleteClass);

module.exports = router;
