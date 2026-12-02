const express = require("express");
const {
  getAdminDashboard,
  getTeacherDashboard,
} = require("../controllers/dashboardController");
const { protect, authorize } = require("../middleware/authMiddleware");
const { resolveAcademicYear } = require("../middleware/academicYear");

const router = express.Router();

router.get(
  "/teacher",
  protect,
  authorize("dashboard", "view", { legacyRoles: ["teacher"] }),
  resolveAcademicYear,
  getTeacherDashboard,
);
router.get(
  "/admin",
  protect,
  authorize("dashboard", "view", { legacyRoles: ["admin"] }),
  resolveAcademicYear,
  getAdminDashboard,
);

module.exports = router;
