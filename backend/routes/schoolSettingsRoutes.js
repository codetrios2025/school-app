const express = require("express");
const router = express.Router();
const {
  getSchoolLogo,
  getSchoolSettings,
  sendTestEmail,
  updateSchoolSettings,
} = require("../controllers/schoolSettingsController");
const { protect, authorize } = require("../middleware/authMiddleware");
const schoolLogoUpload = require("../middleware/schoolLogoUpload");

router.get("/", protect, authorize("settings", "view"), getSchoolSettings);
router.put(
  "/",
  protect,
  authorize("settings", "edit"),
  schoolLogoUpload,
  updateSchoolSettings,
);
router.post("/test-email", protect, authorize("settings", "edit"), sendTestEmail);
router.get("/logo", protect, authorize("settings", "view"), getSchoolLogo);

module.exports = router;
