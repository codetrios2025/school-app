const express = require("express");
const { body, param } = require("express-validator");
const {
  closeAcademicYear,
  createAcademicYear,
  deleteAcademicYear,
  getPromotionHistory,
  listAcademicYears,
  previewPromotion,
  runPromotion,
  setCurrentAcademicYear,
  updateAcademicYear,
} = require("../controllers/academicYearController");
const { protect, authorize } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");

const router = express.Router();
const yearId = [param("id").isMongoId().withMessage("Invalid academic year ID")];
const yearFields = [
  body("name").trim().isLength({ min: 4, max: 20 }),
  body("startDate").isISO8601().withMessage("Enter a valid start date"),
  body("endDate").isISO8601().withMessage("Enter a valid end date"),
  body("status").optional().isIn(["upcoming", "active"]).withMessage("Select a valid academic year status"),
];
const promotionFields = [
  body("fromYearId").isMongoId(),
  body("fromClassId").isMongoId(),
  body("toYearId").isMongoId(),
  body("toClassId").isMongoId(),
  body("decisions").isArray({ min: 1, max: 1000 }),
  body("decisions.*.studentId").isMongoId(),
  body("decisions.*.action").isIn(["promote", "repeat", "left"]),
  body("decisions.*.toClassId").optional().isMongoId(),
];

router.get("/", protect, authorize("academic_year", "view"), listAcademicYears);
router.get("/promotions/preview", protect, authorize("academic_year", "create"), previewPromotion);
router.post("/promotions", protect, authorize("academic_year", "create"), promotionFields, validate, runPromotion);
router.get("/promotions/history", protect, authorize("academic_year", "view"), getPromotionHistory);
router.post("/", protect, authorize("academic_year", "create"), yearFields, validate, createAcademicYear);
router.put("/:id", protect, authorize("academic_year", "edit"), [...yearId, ...yearFields], validate, updateAcademicYear);
router.patch("/:id/current", protect, authorize("academic_year", "edit"), yearId, validate, setCurrentAcademicYear);
router.patch("/:id/close", protect, authorize("academic_year", "edit"), yearId, validate, closeAcademicYear);
router.delete("/:id", protect, authorize("academic_year", "delete"), yearId, validate, deleteAcademicYear);

module.exports = router;
