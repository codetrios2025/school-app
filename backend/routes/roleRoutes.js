const express = require("express");
const router = express.Router();
const {
  assignRole,
  createRole,
  deleteRole,
  getMyPermissions,
  listAssignableUsers,
  listRoles,
  updateRole,
} = require("../controllers/roleController");
const { protect, authorize, requireTenantUser } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const {
  assignRoleValidator,
  createRoleValidator,
  roleIdValidator,
  updateRoleValidator,
} = require("../validators/roleValidator");

router.get("/me/permissions", protect, requireTenantUser, getMyPermissions);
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
