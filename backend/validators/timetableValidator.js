const { body, param, query } = require("express-validator");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const PERIOD_TYPES = ["class", "break", "lunch", "assembly"];
const id = (name) => param(name).isMongoId().withMessage(`Invalid ${name}`);

exports.templateIdValidator = [id("id")];
exports.classQueryValidator = [
  query("classId").isMongoId().withMessage("Select a valid class"),
  query("templateId").optional().isMongoId().withMessage("Select a valid period template"),
];
exports.teacherQueryValidator = [
  query("teacherId").optional().isMongoId().withMessage("Select a valid teacher"),
];
exports.templateBodyValidator = [
  body("name").trim().isLength({ min: 2, max: 80 }),
  body("workingDays").isArray({ min: 1, max: 6 }),
  body("workingDays.*").isIn(DAYS),
  body("periods").isArray({ min: 1, max: 20 }),
  body("periods.*.name").optional({ checkFalsy: true }).trim().isLength({ max: 40 }),
  body("periods.*.startTime").matches(/^([01]\d|2[0-3]):[0-5]\d$/),
  body("periods.*.endTime").matches(/^([01]\d|2[0-3]):[0-5]\d$/),
  body("periods.*.type").isIn(PERIOD_TYPES),
  body("periods.*.order").isInt({ min: 1, max: 20 }),
  body("isDefault").optional().isBoolean(),
];
exports.entryBodyValidator = [
  body("templateId").isMongoId(),
  body("classId").isMongoId(),
  body("day").isIn(DAYS),
  body("periodOrder").isInt({ min: 1, max: 20 }),
  body("subjectId").isMongoId(),
  body("teacherId").isMongoId(),
  body("room").optional({ checkFalsy: true }).trim().isLength({ max: 80 }),
];
exports.entryIdValidator = [id("id")];
exports.copyBodyValidator = [
  body("sourceClassId").isMongoId(),
  body("targetClassId").isMongoId(),
  body("templateId").optional().isMongoId(),
];
exports.freeTeachersQueryValidator = [
  query("date").isISO8601().withMessage("Select a valid date"),
  query("entryId").isMongoId().withMessage("Select a timetable period"),
  query("excludeId").optional().isMongoId(),
];
exports.substitutionListValidator = [
  query("date").optional().isISO8601(),
  query("teacherId").optional().isMongoId(),
];
exports.substitutionBodyValidator = [
  body("date").isISO8601(),
  body("entryId").isMongoId(),
  body("substituteTeacherId").isMongoId(),
  body("reason").optional({ checkFalsy: true }).trim().isLength({ max: 500 }),
];
exports.substitutionIdValidator = [id("id")];
