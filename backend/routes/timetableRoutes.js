const express = require("express");
const {
  copyClassTimetable,
  createEntry,
  createSubstitution,
  createTemplate,
  deleteEntry,
  deleteSubstitution,
  deleteTemplate,
  getClassTimetable,
  getFreeTeachers,
  getTeacherTimetable,
  getTodaySchedule,
  listSubstitutions,
  listTemplates,
  updateEntry,
  updateSubstitution,
  updateTemplate,
} = require("../controllers/timetableController");
const { getSchoolLogo } = require("../controllers/schoolSettingsController");
const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const {
  classQueryValidator,
  copyBodyValidator,
  entryBodyValidator,
  entryIdValidator,
  freeTeachersQueryValidator,
  substitutionBodyValidator,
  substitutionIdValidator,
  substitutionListValidator,
  teacherQueryValidator,
  templateBodyValidator,
  templateIdValidator,
} = require("../validators/timetableValidator");

const router = express.Router();
const read = [protect, authorize("timetable", "view"), resolveAcademicYear];
const requireLeadership = (req, res, next) => {
  if (["Super Admin", "Admin", "Org Admin", "Branch Admin", "Principal"].includes(req.user.roleName)) {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: "Only an Admin or Principal can edit the timetable",
  });
};
const create = [
  protect,
  authorize("timetable", "create", { legacyRoles: ["admin"] }),
  requireLeadership,
  resolveAcademicYear,
  requireWritableAcademicYear,
];
const edit = [
  protect,
  authorize("timetable", "edit", { legacyRoles: ["admin"] }),
  requireLeadership,
  resolveAcademicYear,
  requireWritableAcademicYear,
];
const remove = [
  protect,
  authorize("timetable", "delete", { legacyRoles: ["admin"] }),
  requireLeadership,
  resolveAcademicYear,
  requireWritableAcademicYear,
];

router.get("/logo", ...read, getSchoolLogo);
router.get("/templates", ...read, listTemplates);
router.post("/templates", ...create, templateBodyValidator, validate, createTemplate);
router.put("/templates/:id", ...edit, [...templateIdValidator, ...templateBodyValidator], validate, updateTemplate);
router.delete("/templates/:id", ...remove, templateIdValidator, validate, deleteTemplate);

router.get("/class", ...read, classQueryValidator, validate, getClassTimetable);
router.get("/teacher", ...read, teacherQueryValidator, validate, getTeacherTimetable);
router.get(
  "/today",
  ...read,
  (req, res, next) => {
    if (req.query.date && !/^\d{4}-\d{2}-\d{2}$/.test(req.query.date)) {
      return res.status(400).json({ success: false, message: "Date must use YYYY-MM-DD" });
    }
    return next();
  },
  getTodaySchedule,
);
router.get("/free-teachers", ...read, requireLeadership, freeTeachersQueryValidator, validate, getFreeTeachers);

router.post("/entries", ...create, entryBodyValidator, validate, createEntry);
router.put("/entries/:id", ...edit, [...entryIdValidator, ...entryBodyValidator], validate, updateEntry);
router.delete("/entries/:id", ...remove, entryIdValidator, validate, deleteEntry);
router.post("/copy", ...create, copyBodyValidator, validate, copyClassTimetable);

router.get("/substitutions", ...read, substitutionListValidator, validate, listSubstitutions);
router.post("/substitutions", ...create, substitutionBodyValidator, validate, createSubstitution);
router.put(
  "/substitutions/:id",
  ...edit,
  [...substitutionIdValidator, ...substitutionBodyValidator],
  validate,
  updateSubstitution,
);
router.delete("/substitutions/:id", ...remove, substitutionIdValidator, validate, deleteSubstitution);

module.exports = router;
