const { body, param, query } = require("express-validator");

const examId = param("id").isMongoId().withMessage("Invalid exam ID");
const examBody = [
  body("name").trim().isLength({ min: 2, max: 120 }),
  body("examTypeId").isMongoId(),
  body("classId").isMongoId(),
  body("startDate").isISO8601(),
  body("endDate").isISO8601(),
  body("status").optional().isIn(["draft", "ongoing", "marks_entry"]),
];
const examTypeBody = [
  body("name").trim().isLength({ min: 2, max: 80 }),
  body("weightage").isFloat({ min: 0, max: 100 }),
  body("order").optional().isInt({ min: 0, max: 1000 }),
  body("isActive").optional().isBoolean(),
];
const gradingSchemeBody = [
  body("name").trim().isLength({ min: 2, max: 80 }),
  body("passPercentage").isFloat({ min: 0, max: 100 }),
  body("isDefault").optional().isBoolean(),
  body("ranges").isArray({ min: 1, max: 12 }),
  body("ranges.*.grade").trim().isLength({ min: 1, max: 12 }),
  body("ranges.*.minPercentage").isFloat({ min: 0, max: 100 }),
  body("ranges.*.maxPercentage").isFloat({ min: 0, max: 100 }),
  body("ranges.*.gradePoint").isFloat({ min: 0, max: 10 }),
];
const scheduleBody = [
  body("subjectId").isMongoId(),
  body("date").isISO8601(),
  body("startTime").optional({ checkFalsy: true }).matches(/^([01]\d|2[0-3]):[0-5]\d$/),
  body("endTime").optional({ checkFalsy: true }).matches(/^([01]\d|2[0-3]):[0-5]\d$/),
  body("maxMarks").isFloat({ gt: 0, max: 10000 }),
  body("passMarks").isFloat({ min: 0, max: 10000 }),
];

exports.listExamsValidator = [
  query("classId").optional().isMongoId(),
  query("status").optional().isIn(["draft", "ongoing", "marks_entry", "published"]),
  query("page").optional().isInt({ min: 1 }),
  query("limit").optional().isInt({ min: 1, max: 100 }),
  query("search").optional().isLength({ max: 100 }),
];
exports.examIdValidator = [examId];
exports.examBodyValidator = examBody;
exports.examTypeBodyValidator = examTypeBody;
exports.gradingSchemeBodyValidator = gradingSchemeBody;
exports.idValidator = [param("id").isMongoId()];
exports.scheduleBodyValidator = scheduleBody;
exports.scheduleIdValidator = [examId, param("scheduleId").isMongoId()];
exports.marksQueryValidator = [
  examId,
  query("subjectId").isMongoId().withMessage("Select a valid subject"),
];
exports.marksBodyValidator = [
  examId,
  body("subjectId").isMongoId(),
  body("entries").isArray({ min: 1, max: 1000 }),
  body("entries.*").isObject(),
  body("entries.*.studentId").isMongoId(),
  body("entries.*.isAbsent").optional().isBoolean(),
  body("entries.*.marksObtained").optional({ checkFalsy: true, nullable: true }).isFloat({ min: 0, max: 10000 }),
  body("entries.*.remarks").optional().isLength({ max: 500 }),
];
exports.actionValidator = [
  examId,
  param("action").isIn(["publish", "unpublish", "unlock"]),
];
