const express = require("express");
const { body, param, query } = require("express-validator");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const controller = require("../controllers/dataManagementController");

const router = express.Router();
router.use(protect);

const auditRead = [authorize("audit_log", "view"), requireModule("audit_log")];
const auditExport = [authorize("audit_log", "export"), requireModule("audit_log")];
const dataRead = [authorize("backup_export", "view"), requireModule("backup_export")];
const dataCreate = [authorize("backup_export", "create"), requireModule("backup_export")];
const dataEdit = [authorize("backup_export", "edit"), requireModule("backup_export")];
const dataDelete = [authorize("backup_export", "delete"), requireModule("backup_export")];
const exportCreate = [
  (req, res, next) => (["payroll", "library"].includes(req.body?.dataset)
    ? authorize(req.body.dataset, "export")(req, res, next)
    : authorize("backup_export", "create")(req, res, next)),
  (req, res, next) => (["payroll", "library"].includes(req.body?.dataset)
    ? requireModule(req.body.dataset)(req, res, next)
    : requireModule("backup_export")(req, res, next)),
];
const auditFilterValidators = [
  query("from").optional().isISO8601(),
  query("to").optional().isISO8601(),
  query("userId").optional().isMongoId(),
  query("module").optional().isString().trim().isLength({ max: 80 }),
  query("action").optional().isIn(["create", "read", "update", "delete", "login", "logout", "failed_login", "export", "restore", "publish", "role_change", "password_reset", "impersonation"]),
  query("entity").optional().isString().trim().isLength({ max: 100 }),
  query("search").optional().isString().trim().isLength({ max: 100 }),
  query("limit").optional().isInt({ min: 1, max: 500 }),
];

router.get("/audit", ...auditRead, auditFilterValidators, validate, controller.listAudit);
router.get(
  "/audit/record/:entityType/:id",
  ...auditRead,
  param("entityType").isIn(["Student", "Fee", "Exam", "ExamResult"]),
  param("id").isMongoId(),
  validate,
  controller.recordHistory,
);
router.get("/audit/export.csv", ...auditExport, auditFilterValidators, validate, controller.exportAudit);
router.get("/audit/retention", ...auditRead, controller.getRetention);
router.patch(
  "/audit/retention",
  ...[authorize("audit_log", "edit"), requireModule("audit_log")],
  body("retentionMonths").isInt({ min: 1, max: 120 }),
  validate,
  controller.updateRetention,
);
router.get("/branches", ...dataRead, controller.getBranchOptions);
router.get("/jobs", ...dataRead, controller.listJobs);
router.get("/backups/settings", ...dataRead, controller.getBackupSettings);
router.patch(
  "/backups/settings",
  ...dataEdit,
  body("schedule").isIn(["disabled", "daily", "weekly"]),
  body("dayOfWeek").optional().isInt({ min: 0, max: 6 }),
  validate,
  controller.updateBackupSettings,
);
router.post(
  "/exports",
  ...exportCreate,
  body("dataset").isIn(controller.validExportDatasets),
  body("format").optional().isIn(["csv", "xlsx"]),
  validate,
  controller.createExport,
);
router.post("/backups", ...dataCreate, controller.createBackup);
router.get("/jobs/:id/download", ...dataRead, param("id").isMongoId(), validate, controller.downloadJob);
router.post("/backups/:id/preview", ...dataEdit, param("id").isMongoId(), validate, controller.previewRestore);
router.post(
  "/backups/:id/restore",
  ...dataEdit,
  param("id").isMongoId(),
  body("confirmation").isString().trim().notEmpty(),
  body("mode").optional().isIn(["merge", "replace"]),
  validate,
  controller.restoreBackup,
);
router.delete("/backups/:id", ...dataDelete, param("id").isMongoId(), validate, controller.deleteBackup);

module.exports = router;
