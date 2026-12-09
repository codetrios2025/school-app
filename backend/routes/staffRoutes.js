const express = require("express");
const router = express.Router();
const controller = require("../controllers/staffHrController");
const { protect, authorize, requireModule } = require("../middleware/authMiddleware");
const teacherUpload = require("../middleware/teacherUpload");

const read = [protect, authorize("staff", "view"), requireModule("staff")];
const create = [protect, authorize("staff", "create"), requireModule("staff")];
const edit = [protect, authorize("staff", "edit"), requireModule("staff")];
const remove = [protect, authorize("staff", "delete"), requireModule("staff")];

router.get("/", ...read, controller.listStaff);
router.get("/:id/photo", ...read, controller.getStaffPhoto);
router.post("/", ...create, teacherUpload, controller.createStaff);
router.put("/:id", ...edit, teacherUpload, controller.updateStaff);
router.patch("/:id/deactivate", ...remove, controller.deactivateStaff);

module.exports = router;
