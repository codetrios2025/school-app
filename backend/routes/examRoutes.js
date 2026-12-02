const express = require("express");
const {
  changeExamState,
  createExam,
  createExamType,
  createGradingScheme,
  createSchedule,
  deleteExam,
  deleteExamType,
  deleteGradingScheme,
  deleteSchedule,
  getExamSettings,
  getMarksEntry,
  listExams,
  listSchedule,
  saveMarks,
  updateExam,
  updateExamType,
  updateGradingScheme,
  updateSchedule,
} = require("../controllers/examController");
const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const {
  actionValidator,
  examBodyValidator,
  examIdValidator,
  examTypeBodyValidator,
  gradingSchemeBodyValidator,
  idValidator,
  listExamsValidator,
  marksBodyValidator,
  marksQueryValidator,
  scheduleBodyValidator,
  scheduleIdValidator,
} = require("../validators/examValidator");

const router = express.Router();
const read = [protect, authorize("exams", "view", { legacyRoles: ["admin", "teacher"] }), resolveAcademicYear];
const adminCreate = [protect, authorize("exams", "create", { legacyRoles: ["admin"] }), resolveAcademicYear, requireWritableAcademicYear];
const adminEdit = [protect, authorize("exams", "edit", { legacyRoles: ["admin"] }), resolveAcademicYear, requireWritableAcademicYear];

router.get("/", ...read, listExamsValidator, validate, listExams);
router.get("/settings", ...read, getExamSettings);
router.post("/grading-schemes", ...adminCreate, gradingSchemeBodyValidator, validate, createGradingScheme);
router.put("/grading-schemes/:id", ...adminEdit, [...idValidator, ...gradingSchemeBodyValidator], validate, updateGradingScheme);
router.delete("/grading-schemes/:id", protect, authorize("exams", "delete", { legacyRoles: ["admin"] }), resolveAcademicYear, requireWritableAcademicYear, idValidator, validate, deleteGradingScheme);
router.post("/types", ...adminCreate, examTypeBodyValidator, validate, createExamType);
router.put("/types/:id", ...adminEdit, [...idValidator, ...examTypeBodyValidator], validate, updateExamType);
router.delete("/types/:id", protect, authorize("exams", "delete", { legacyRoles: ["admin"] }), resolveAcademicYear, requireWritableAcademicYear, idValidator, validate, deleteExamType);

router.get("/:id/schedule", ...read, examIdValidator, validate, listSchedule);
router.post("/:id/schedule", ...adminCreate, scheduleBodyValidator, validate, createSchedule);
router.put("/:id/schedule/:scheduleId", ...adminEdit, scheduleIdValidator, scheduleBodyValidator, validate, updateSchedule);
router.delete("/:id/schedule/:scheduleId", protect, authorize("exams", "delete", { legacyRoles: ["admin"] }), resolveAcademicYear, requireWritableAcademicYear, scheduleIdValidator, validate, deleteSchedule);
router.get("/:id/marks", ...read, marksQueryValidator, validate, getMarksEntry);
router.post("/:id/marks", protect, authorize("exams", "edit", { legacyRoles: ["admin", "teacher"] }), resolveAcademicYear, requireWritableAcademicYear, marksBodyValidator, validate, saveMarks);
router.patch("/:id/:action", ...adminEdit, actionValidator, validate, changeExamState);

router.post("/", ...adminCreate, examBodyValidator, validate, createExam);
router.put("/:id", ...adminEdit, [...examIdValidator, ...examBodyValidator], validate, updateExam);
router.delete("/:id", protect, authorize("exams", "delete", { legacyRoles: ["admin"] }), resolveAcademicYear, requireWritableAcademicYear, examIdValidator, validate, deleteExam);

module.exports = router;
