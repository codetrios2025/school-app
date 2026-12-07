const express = require("express");
const router = express.Router();
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const { resolveAcademicYear } = require("../middleware/academicYear");
const upload = require("../middleware/communicationUpload");
const controller = require("../controllers/communicationController");

const access = (action) => [
  protect,
  authorize("communication", action),
  requireModule("communication"),
];
const read = access("view");
const create = access("create");
const edit = access("edit");

router.get("/announcements", ...read, controller.listAnnouncements);
router.post("/announcements", ...create, resolveAcademicYear, upload, controller.createAnnouncement);
router.get("/announcements/:id/attachment", ...read, controller.downloadAttachment);
router.delete("/announcements/:id", ...access("delete"), controller.removeAnnouncement);

router.get("/classes", ...read, resolveAcademicYear, controller.getClasses);
router.get("/audience/students", ...read, resolveAcademicYear, controller.searchStudents);
router.post("/audience/preview", ...create, resolveAcademicYear, controller.previewAudience);

router.get("/templates", ...read, controller.listTemplates);
router.post("/templates", ...create, controller.createTemplate);
router.put("/templates/:id", ...edit, controller.updateTemplate);
router.delete("/templates/:id", ...access("delete"), controller.deleteTemplate);

router.get("/delivery-log", ...read, controller.listDeliveryLogs);
router.post("/delivery-log/:id/retry", ...edit, controller.retryDelivery);

router.get("/alerts", ...read, controller.getAlerts);
router.put("/alerts", ...edit, controller.updateAlerts);
router.get("/providers", ...read, controller.getProviderSettings);
router.put("/providers", ...edit, controller.saveProviderSettings);
router.post("/providers/test", ...create, controller.sendTestMessage);
router.get("/quota", ...read, controller.getQuota);

router.get("/preferences", ...read, controller.getPreferences);
router.put("/preferences", ...edit, controller.updatePreferences);

module.exports = router;
