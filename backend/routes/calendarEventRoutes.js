const express = require("express");
const { body, param, query } = require("express-validator");
const controller = require("../controllers/calendarEventController");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");

const router = express.Router();
const access = (action) => [
  protect,
  authorize("events", action),
  requireModule("events"),
];
const read = [...access("view"), resolveAcademicYear];
const attendanceRead = [
  protect,
  authorize("attendance", "view", { legacyRoles: ["admin", "teacher"] }),
  resolveAcademicYear,
];
const create = [...access("create"), resolveAcademicYear, requireWritableAcademicYear];
const edit = [...access("edit"), resolveAcademicYear, requireWritableAcademicYear];

router.get("/upcoming", ...read, controller.listUpcomingEvents);
router.get("/classes", ...read, controller.listEventClasses);
router.get("/date-warning", ...read, [
  query("date").matches(/^\d{4}-\d{2}-\d{2}$/).withMessage("Enter a valid date"),
  query("classId").optional().isMongoId().withMessage("Select a valid class"),
], validate, controller.getAvailability);
router.get("/availability", ...attendanceRead, [
  query("date").matches(/^\d{4}-\d{2}-\d{2}$/).withMessage("Enter a valid date"),
  query("classId").optional().isMongoId().withMessage("Select a valid class"),
], validate, controller.getAvailability);
router.get("/weekly-offs", ...read, controller.getWeeklyOffs);
router.put("/weekly-offs", ...edit, [
  body("weekdays").optional().isArray(),
  body("nthWeekdays").optional().isArray(),
], validate, controller.updateWeeklyOffs);
router.get("/", ...read, [
  query("from").optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  query("to").optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  query("classId").optional().isMongoId(),
], validate, controller.listEvents);
router.post("/import", ...create, controller.importEvents);
router.post("/", ...create, controller.createEvent);
router.put("/:id", ...edit, param("id").isMongoId(), validate, controller.updateEvent);
router.patch("/:id/cancel", ...edit, param("id").isMongoId(), validate, controller.cancelEvent);
router.delete("/:id", ...access("delete"), resolveAcademicYear, requireWritableAcademicYear, param("id").isMongoId(), validate, controller.deleteEvent);

module.exports = router;
