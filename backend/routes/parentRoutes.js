const express = require("express");
const { protect, authorize } = require("../middleware/authMiddleware");
const { getDashboard } = require("../controllers/portalController");
const { resolveAcademicYear } = require("../middleware/academicYear");
const { query } = require("express-validator");
const validate = require("../middleware/validate");

const router = express.Router();

router.get(
  "/dashboard",
  protect,
  authorize("portal", "view", { legacyRoles: ["parent", "student"] }),
  resolveAcademicYear,
  query("studentId").optional().isMongoId().withMessage("Invalid student ID"),
  validate,
  getDashboard,
);

module.exports = router;
