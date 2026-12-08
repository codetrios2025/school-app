const express = require("express");
const router = express.Router();
const {
  getSchoolLogo,
  getSchoolBranding,
  getSchoolSettings,
  getSchoolSettingsImage,
  sendTestEmail,
  updateSchoolSettings,
} = require("../controllers/schoolSettingsController");
const { protect, authorize, requireTenantUser } = require("../middleware/authMiddleware");
const schoolLogoUpload = require("../middleware/schoolLogoUpload");

router.get("/", protect, authorize("school_settings", "view"), getSchoolSettings);
router.get("/branding", protect, requireTenantUser, getSchoolBranding);
router.get("/branding/logo", protect, requireTenantUser, getSchoolLogo);
router.put(
  "/",
  protect,
  authorize("school_settings", "edit"),
  schoolLogoUpload,
  updateSchoolSettings,
);
router.post("/test-email", protect, authorize("school_settings", "edit"), sendTestEmail);
router.get("/logo", protect, authorize("school_settings", "view"), getSchoolLogo);
router.get("/:asset", protect, authorize("school_settings", "view"), getSchoolSettingsImage);

module.exports = router;
