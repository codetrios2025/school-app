const express = require("express");
const router = express.Router();
const controller = require("../controllers/staffHrController");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const { resolveAcademicYear } = require("../middleware/academicYear");
const leaveAttachmentUpload = require("../middleware/leaveAttachmentUpload");

const attendanceRead = [
  protect,
  authorize("staff_attendance", "view", { legacyRoles: ["admin"] }),
  requireModule("staff_attendance"),
  resolveAcademicYear,
];
const attendanceEdit = [
  protect,
  authorize("staff_attendance", "edit", { legacyRoles: ["admin"] }),
  requireModule("staff_attendance"),
  resolveAcademicYear,
];
const attendanceCreate = [
  protect,
  authorize("staff_attendance", "create", {
    legacyRoles: ["admin"],
    requireAll: [{ module: "staff_attendance", action: "edit" }],
  }),
  requireModule("staff_attendance"),
  resolveAcademicYear,
];
const leaveRead = [
  protect,
  authorize("leave", "view", { legacyRoles: ["admin"] }),
  requireModule("leave"),
  resolveAcademicYear,
];
const leaveEdit = [
  protect,
  authorize("leave", "edit", { legacyRoles: ["admin"] }),
  requireModule("leave"),
  resolveAcademicYear,
];
const employeeSelfService = [
  protect,
  authorize("staff_attendance", "view", { selfService: true }),
  requireModule("staff_attendance"),
  authorize("leave", "view", { selfService: true }),
  requireModule("leave"),
  resolveAcademicYear,
];

router.get("/employees", ...attendanceRead, controller.listEmployees);
router.get("/summary", ...attendanceRead, controller.getDashboardSummary);
router.get("/settings", ...attendanceRead, controller.getAttendanceSettings);
router.put("/settings", ...attendanceEdit, controller.updateAttendanceSettings);
router.get("/today", ...attendanceRead, controller.getTodayAttendance);
router.get("/register", ...attendanceRead, controller.getAttendanceRegister);
router.get("/employment-conflicts", ...attendanceRead, controller.getEmploymentConflicts);
router.post("/employment-conflicts/remove", ...attendanceEdit, controller.removeEmploymentConflicts);
router.get("/export", ...attendanceRead, controller.exportAttendanceCsv);
router.post("/import/preview", ...attendanceRead, controller.previewAttendanceImport);
router.post("/mark", ...attendanceCreate, controller.markAttendance);
router.post("/lock", ...attendanceEdit, controller.lockAttendanceMonth);

router.get("/my", ...employeeSelfService, controller.getMyHr);
router.post(
  "/check-in",
  protect,
  authorize("staff_attendance", "create", { selfService: true }),
  requireModule("staff_attendance"),
  resolveAcademicYear,
  controller.checkIn,
);
router.post(
  "/check-out",
  protect,
  authorize("staff_attendance", "create", { selfService: true }),
  requireModule("staff_attendance"),
  resolveAcademicYear,
  controller.checkOut,
);

router.get("/leave/types", ...[
  protect,
  authorize("leave", "view", { legacyRoles: ["admin", "teacher", "staff"] }),
  requireModule("leave"),
  resolveAcademicYear,
], controller.listLeaveTypes);
router.post("/leave/types", ...leaveEdit, controller.saveLeaveType);
router.put("/leave/types/:id", ...leaveEdit, controller.saveLeaveType);
router.get("/leave/settings", ...leaveRead, controller.getLeaveSettings);
router.put("/leave/settings", ...leaveEdit, controller.updateLeaveSettings);
router.get("/leave/requests", ...leaveRead, controller.listLeaveRequests);
router.get("/leave/balances", ...leaveRead, controller.listLeaveBalances);
router.get(
  "/leave/requests/:id/attachment",
  ...employeeSelfService,
  controller.getLeaveAttachment,
);
router.get("/leave/my-history", ...employeeSelfService, controller.getMyLeaveHistory);
router.post("/leave/requests/on-behalf", ...leaveEdit, leaveAttachmentUpload, controller.createLeaveRequestOnBehalf);
router.post("/leave/requests", ...employeeSelfService, leaveAttachmentUpload, controller.createLeaveRequest);
router.post("/leave/requests/:id/decision", ...leaveEdit, controller.decideLeaveRequest);
router.patch("/leave/requests/:id/cancel", ...employeeSelfService, controller.cancelLeaveRequest);
router.get("/leave/requests/:id/periods", ...leaveRead, controller.getLeaveRequestPeriods);
router.patch("/leave/balances", ...leaveEdit, controller.adjustLeaveBalance);

module.exports = router;
