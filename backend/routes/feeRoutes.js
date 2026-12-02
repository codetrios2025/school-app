const express = require("express");
const router = express.Router();

const {
  createFee,
  getFees,
  getFeeStudents,
  importFees,
  recordPayment,
  reviewPaymentSubmission,
  submitPayment,
} = require("../controllers/feeController");
const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear, requireWritableAcademicYear } = require("../middleware/academicYear");
const validate = require("../middleware/validate");
const {
  createFeeValidator,
  getFeesValidator,
  importFeesValidator,
  recordPaymentValidator,
  reviewPaymentSubmissionValidator,
  submitPaymentValidator,
} = require("../validators/feeValidator");

router.post(
  "/import",
  protect,
  authorize("fees", "create", {
    legacyRoles: ["admin"],
    requireAll: [{ module: "fees", action: "edit" }],
  }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  importFeesValidator,
  validate,
  importFees,
);
router.get(
  "/students",
  protect,
  authorize("fees", "create", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  getFeeStudents,
);
router.get(
  "/",
  protect,
  authorize("fees", "view", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  getFeesValidator,
  validate,
  getFees,
);
router.post(
  "/",
  protect,
  authorize("fees", "create", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  createFeeValidator,
  validate,
  createFee,
);
router.post(
  "/:id/payments",
  protect,
  authorize("fees", "edit"),
  resolveAcademicYear,
  requireWritableAcademicYear,
  recordPaymentValidator,
  validate,
  recordPayment,
);
router.post(
  "/:id/submissions",
  protect,
  authorize("fees", "create", { legacyRoles: [] }),
  resolveAcademicYear,
  requireWritableAcademicYear,
  submitPaymentValidator,
  validate,
  submitPayment,
);
router.put(
  "/:id/submissions/:submissionId/review",
  protect,
  authorize("fees", "edit"),
  resolveAcademicYear,
  requireWritableAcademicYear,
  reviewPaymentSubmissionValidator,
  validate,
  reviewPaymentSubmission,
);

module.exports = router;
