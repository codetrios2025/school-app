const express = require("express");
const rateLimit = require("express-rate-limit");
const { body, param, query } = require("express-validator");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const controller = require("../controllers/admissionsController");

const router = express.Router();
const publicLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many enquiry attempts. Please try again later." },
});
const access = (action) => [
  protect,
  authorize("admissions", action),
  requireModule("admissions"),
];
const read = [...access("view"), resolveAcademicYear];
const create = [...access("create"), resolveAcademicYear, requireWritableAcademicYear];
const edit = [...access("edit"), resolveAcademicYear, requireWritableAcademicYear];

router.get("/public/:slug/branches", publicLimiter, controller.publicBranches);
router.get("/public/:slug", publicLimiter, controller.publicInfo);
router.get("/public/:slug/logo", publicLimiter, controller.publicLogo);
router.get("/public/:slug/captcha", publicLimiter, controller.publicCaptcha);
router.post("/public/:slug/enquiries", publicLimiter, [
  body("captchaToken").isString().isLength({ min: 20, max: 2000 }),
  body("captchaAnswer").isString().isLength({ min: 1, max: 8 }),
  body("branchId").isMongoId(),
  body("childName").isString().trim().isLength({ min: 2, max: 100 }),
  body("parentName").isString().trim().isLength({ min: 2, max: 100 }),
  body("phone").isString().trim().isLength({ min: 10, max: 13 }),
  body("email").optional({ values: "falsy" }).isEmail().normalizeEmail(),
  body("dateOfBirth").isISO8601().toDate(),
  body("classApplyingFor").isMongoId(),
  body("message").optional({ values: "falsy" }).isString().isLength({ max: 2000 }),
], validate, controller.publicEnquiry);

router.get("/overview", ...read, controller.overview);
router.get("/classes", ...read, controller.listClasses);
router.get("/staff", ...read, controller.listStaff);
router.get("/enquiries", ...read, controller.listEnquiries);
router.post("/enquiries/import/preview", ...create, controller.previewImport);
router.post("/enquiries/import", ...create, controller.importEnquiries);
router.post("/enquiries", ...create, [
  body("childName").isString().trim().isLength({ min: 2, max: 100 }),
  body("parentName").isString().trim().isLength({ min: 2, max: 100 }),
  body("phone").isString().trim().isLength({ min: 10, max: 13 }),
  body("email").optional({ values: "falsy" }).isEmail().normalizeEmail(),
  body("dateOfBirth").isISO8601().toDate(),
  body("classApplyingFor").isMongoId(),
  body("source").optional().isIn(["walk-in", "phone", "website", "referral", "social media", "other"]),
  body("gender").optional().isIn(["male", "female", "other"]),
], validate, controller.createEnquiry);
router.get("/enquiries/:id", ...read, param("id").isMongoId(), validate, controller.getEnquiry);
router.put("/enquiries/:id", ...edit, param("id").isMongoId(), validate, controller.updateEnquiry);
router.post("/enquiries/:id/notes", ...create, param("id").isMongoId(), body("note").isString().trim().isLength({ min: 1, max: 1000 }), validate, controller.addNote);
router.post("/enquiries/:id/application", ...create, param("id").isMongoId(), validate, controller.createApplication);
router.post("/enquiries/:id/follow-ups", ...create, param("id").isMongoId(), body("dueAt").isISO8601(), validate, controller.createFollowUp);
router.delete("/enquiries/:id", ...access("delete"), resolveAcademicYear, param("id").isMongoId(), validate, controller.deleteEnquiry);

router.get("/applications", ...read, controller.listApplications);
router.get("/applications/:id", ...read, param("id").isMongoId(), validate, controller.getApplication);
router.put("/applications/:id", ...edit, param("id").isMongoId(), validate, controller.updateApplication);
router.get("/siblings", ...read, query("search").optional().isString().isLength({ max: 100 }), validate, controller.searchSiblings);
router.post("/applications/:id/admit", ...create, param("id").isMongoId(), [
  body("classId").isMongoId(),
  body("rollNumber").isString().trim().isLength({ min: 1, max: 50 }),
  body("capacityOverrideReason").optional().isString().isLength({ max: 1000 }),
  body("confirmDuplicate").optional().isBoolean(),
], validate, controller.admitApplication);
router.post("/applications/:id/documents", ...create, param("id").isMongoId(), validate, controller.uploadMiddleware, controller.uploadDocuments);
router.get("/applications/:id/documents/:fileId", ...read, param("id").isMongoId(), param("fileId").isMongoId(), validate, controller.downloadDocument);

router.get("/follow-ups", ...read, controller.listFollowUps);
router.patch("/follow-ups/:id", ...edit, param("id").isMongoId(), [
  body("done").optional().isBoolean(),
  body("nextFollowUpAt").optional().isISO8601(),
], validate, controller.updateFollowUp);
router.get("/reports", ...access("export"), resolveAcademicYear, controller.reports);
router.get("/settings", ...read, controller.getSettings);
router.put("/settings", ...edit, controller.updateSettings);
router.put("/seats/:classId", ...edit, param("classId").isMongoId(), body("capacity").isInt({ min: 0, max: 10000 }), validate, controller.updateSeatCapacity);

module.exports = router;
