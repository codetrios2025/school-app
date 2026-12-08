const express = require("express");
const rateLimit = require("express-rate-limit");
const { body, param, query } = require("express-validator");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const controller = require("../controllers/certificatesController");

const router = express.Router();
const verificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many verification attempts. Please try again later." },
});
const access = (action) => [
  protect,
  authorize("certificates", action),
  requireModule("certificates"),
];
const read = [...access("view"), resolveAcademicYear];
const create = [...access("create"), resolveAcademicYear, requireWritableAcademicYear];
const edit = [...access("edit"), resolveAcademicYear, requireWritableAcademicYear];

router.get("/verify/:token", verificationLimiter, param("token").isString().isLength({ min: 32, max: 200 }), validate, controller.verifyCertificate);

router.get("/templates", ...read, controller.listTemplates);
router.get("/branding", ...read, controller.getBranding);
router.put("/templates/:type", ...edit, param("type").isString(), [
  body("title").optional().isString().trim().isLength({ min: 1, max: 120 }),
  body("bodyText").optional().isString().isLength({ min: 1, max: 10000 }),
  body("feeAmount").optional().isFloat({ min: 0 }),
  body("isActive").optional().isBoolean(),
  body("numberPrefix").optional().isString().isLength({ min: 1, max: 20 }),
  body("startNumber").optional().isInt({ min: 1 }),
  body("numberPadding").optional().isInt({ min: 1, max: 10 }),
], validate, controller.updateTemplate);

router.get("/overview", ...read, controller.getOverview);
router.get("/reports", ...access("export"), resolveAcademicYear, controller.getReports);
router.get("/requests/mine", ...read, controller.myRequests);
router.get("/students/mine", ...read, controller.eligibleStudents);
router.get("/requests", ...read, query("limit").optional().isInt({ min: 1, max: 500 }), validate, controller.listRequests);
router.post("/requests", ...create, [
  body("studentId").isMongoId(),
  body("type").isString().isLength({ min: 1, max: 50 }),
  body("reason").optional().isString().isLength({ max: 1000 }),
  body("directIssue").optional().isBoolean(),
  body("tcDetails").optional().isObject(),
], validate, controller.createRequest);
router.get("/requests/:id", ...read, param("id").isMongoId(), validate, controller.getRequest);
router.get("/requests/:id/checks", ...read, param("id").isMongoId(), validate, controller.getRequestChecks);
router.get("/requests/:id/download", ...read, param("id").isMongoId(), validate, controller.downloadCertificate);
router.patch("/requests/:id/review", ...edit, param("id").isMongoId(), [
  body("decision").isIn(["approve", "reject", "review"]),
  body("remarks").optional().isString().isLength({ max: 1000 }),
  body("overrideReason").optional().isString().isLength({ max: 1000 }),
], validate, controller.reviewRequest);
router.post("/requests/:id/issue", ...edit, param("id").isMongoId(), [
  body("tcDetails").optional().isObject(),
  body("overrideReason").optional().isString().isLength({ max: 1000 }),
], validate, controller.issueRequest);
router.post("/requests/:id/replacements", ...create, param("id").isMongoId(), [
  body("reason").isString().trim().isLength({ min: 5, max: 1000 }),
  body("duplicate").optional().isBoolean(),
], validate, controller.createReplacement);
router.post("/requests/:id/cancel", ...edit, param("id").isMongoId(), body("reason").isString().trim().isLength({ min: 5, max: 1000 }), validate, controller.cancelRequest);
router.post("/requests/:id/reverse-leaving", ...access("edit"), resolveAcademicYear, param("id").isMongoId(), body("reason").isString().trim().isLength({ min: 5, max: 1000 }), validate, controller.reverseTransferCertificate);
router.post("/bulk", ...create, [
  body("type").isString().isLength({ min: 1, max: 50 }),
  body("studentIds").optional().isArray({ min: 1, max: 500 }),
  body("studentIds.*").optional().isMongoId(),
  body("classId").optional().isMongoId(),
  body("reason").optional().isString().isLength({ max: 1000 }),
], validate, controller.bulkIssue);
router.get("/register/export", ...access("export"), resolveAcademicYear, controller.exportRegister);

module.exports = router;
