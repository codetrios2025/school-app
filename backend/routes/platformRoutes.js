const express = require("express");
const { query } = require("express-validator");
const controller = require("../controllers/platformController");
const { protectPlatform, requirePlatformPermission } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");

const router = express.Router();
router.use(protectPlatform);

router.get("/dashboard", requirePlatformPermission("dashboard:view"), controller.dashboard);
router.get(
  "/reports",
  requirePlatformPermission((req) =>
    req.query.format === "csv" ? "reports:export" : "reports:view",
  ),
  controller.reports,
);
router.get("/organizations", requirePlatformPermission("organizations:view"), controller.listOrganizations);
router.post("/organizations", requirePlatformPermission("organizations:create"), controller.createOrganization);
router.get("/organizations/:id", requirePlatformPermission("organizations:view"), controller.getOrganizationDetails);
router.patch("/organizations/:id", requirePlatformPermission("organizations:edit"), controller.updateOrganization);
router.delete("/organizations/:id", requirePlatformPermission("organizations:delete"), controller.deleteOrganization);
router.post("/organizations/:id/impersonate", requirePlatformPermission("organizations:impersonate"), controller.impersonateOrganization);
router.get("/branches", requirePlatformPermission("branches:view"), controller.listBranches);
router.post("/branches", requirePlatformPermission("branches:create"), controller.createBranch);
router.patch("/branches/:id", requirePlatformPermission("branches:edit"), controller.updateBranch);
router.delete("/branches/:id", requirePlatformPermission("branches:delete"), controller.deleteBranch);
router.get("/plans", requirePlatformPermission("plans:view"), controller.listPlans);
router.post("/plans", requirePlatformPermission("plans:create"), controller.createPlan);
router.patch("/plans/:id", requirePlatformPermission("plans:edit"), controller.updatePlan);
router.delete("/plans/:id", requirePlatformPermission("plans:delete"), controller.deletePlan);
router.get("/subscriptions/plan-requests/count", requirePlatformPermission("subscriptions:view"), controller.countPendingPlanChangeRequests);
router.get("/subscriptions", requirePlatformPermission("subscriptions:view"), controller.listSubscriptions);
router.patch("/subscriptions/:id", requirePlatformPermission("subscriptions:edit"), controller.updateSubscription);
router.patch("/subscriptions/:id/plan-change-request", requirePlatformPermission("subscriptions:edit"), controller.reviewPlanChangeRequest);
router.get("/invoices/settings", requirePlatformPermission("invoices:create"), controller.getInvoiceSettings);
router.get("/invoices", requirePlatformPermission("invoices:view"), controller.listInvoices);
router.get("/invoices/:id/export", requirePlatformPermission("invoices:export"), controller.exportInvoice);
router.post("/invoices", requirePlatformPermission("invoices:create"), controller.createInvoice);
router.post("/invoices/:id/payments", requirePlatformPermission("invoices:edit"), controller.markInvoicePaid);
router.patch("/invoices/:id", requirePlatformPermission("invoices:edit"), controller.updateInvoice);
router.post("/invoices/:id/void", requirePlatformPermission("invoices:edit"), controller.voidInvoice);
router.get("/users", requirePlatformPermission("platform_users:view"), controller.listPlatformUsers);
router.post("/users", requirePlatformPermission("platform_users:create"), controller.createPlatformUser);
router.patch("/users/:id", requirePlatformPermission("platform_users:edit"), controller.updatePlatformUser);
router.post("/users/:id/reset-password", requirePlatformPermission("platform_users:edit"), controller.resetPlatformUserPassword);
router.get("/roles", requirePlatformPermission("platform_users:view"), controller.listPlatformRoles);
router.post("/roles/sync", requirePlatformPermission("platform_users:edit"), controller.syncPlatformRoles);
router.patch("/roles/:role", requirePlatformPermission("platform_users:edit"), controller.updatePlatformRole);
router.get("/tickets", requirePlatformPermission("support:view"), controller.listTickets);
router.get("/tickets/:id", requirePlatformPermission("support:view"), controller.getTicket);
router.patch("/tickets/:id", requirePlatformPermission("support:edit"), controller.updateTicket);
router.post("/tickets/:id/replies", requirePlatformPermission("support:edit"), controller.replyToTicket);
router.get("/modules", requirePlatformPermission("modules:view"), controller.listModules);
router.post("/modules/sync", requirePlatformPermission("modules:edit"), controller.syncModules);
router.patch("/modules/:key", requirePlatformPermission("modules:edit"), controller.upsertModule);
router.get(
  "/audit-logs",
  requirePlatformPermission("audit_logs:view"),
  query("organizationId").optional().isMongoId(),
  query("action").optional().isString().trim().isLength({ max: 80 }),
  validate,
  controller.listAuditLogs,
);
router.get("/backups", requirePlatformPermission("backups:view"), controller.listPlatformBackups);
router.post("/backups", requirePlatformPermission("backups:create"), controller.triggerPlatformBackup);
router.get("/settings", requirePlatformPermission("settings:view"), controller.getSystemSettings);
router.patch("/settings", requirePlatformPermission("settings:edit"), controller.updateSystemSettings);

module.exports = router;
