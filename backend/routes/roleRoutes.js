const express = require("express");
const router = express.Router();
const { param } = require("express-validator");
const {
  assignRole,
  createRole,
  deleteRole,
  getMyPermissions,
  listAssignableUsers,
  listRoles,
  updateRole,
} = require("../controllers/roleController");
const {
  listStaff,
  createStaffUser,
  updateStaffUser,
  resetStaffPassword,
} = require("../controllers/staffController");
const { protect, authorize, requireTenantUser } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const {
  assignRoleValidator,
  createRoleValidator,
  roleIdValidator,
  updateRoleValidator,
} = require("../validators/roleValidator");

router.get("/me/permissions", protect, requireTenantUser, getMyPermissions);
router.get("/staff", protect, authorize("roles", "view"), listStaff);
router.post("/staff", protect, authorize("roles", "create"), createStaffUser);
const staffIdValidator = [param("id").isMongoId().withMessage("Invalid user ID")];
router.patch("/staff/:id", protect, authorize("roles", "edit"), staffIdValidator, validate, updateStaffUser);
router.post("/staff/:id/reset-password", protect, authorize("roles", "edit"), staffIdValidator, validate, resetStaffPassword);
router.get(
  "/users",
  protect,
  authorize("roles", "view"),
  listAssignableUsers,
);
router.patch(
  "/users/:userId/role",
  protect,
  authorize("roles", "edit"),
  assignRoleValidator,
  validate,
  assignRole,
);
router.get("/", protect, authorize("roles", "view"), listRoles);
router.post(
  "/",
  protect,
  authorize("roles", "create"),
  createRoleValidator,
  validate,
  createRole,
);
router.put(
  "/:id",
  protect,
  authorize("roles", "edit"),
  updateRoleValidator,
  validate,
  updateRole,
);
router.delete(
  "/:id",
  protect,
  authorize("roles", "delete"),
  roleIdValidator,
  validate,
  deleteRole,
);

module.exports = router;
