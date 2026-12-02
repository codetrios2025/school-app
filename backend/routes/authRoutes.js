const express = require("express");
const router = express.Router();

const {
  register,
  login,
  createTeacher,
  getTeachers,
  deleteTeacher,
  changePassword,
  forgotPassword,
  resetPassword,
} = require("../controllers/authController");
const validate = require("../middleware/validate");
const { registerValidator } = require("../validators/authValidator");
const { protect, authorize } = require("../middleware/authMiddleware");
const { body } = require("express-validator");

router.post("/register", registerValidator, validate, register);
router.post("/login", login);
router.post(
  "/change-password",
  protect,
  authorize("settings", "edit", { selfService: true }),
  [
    body("oldPassword").isString().notEmpty().withMessage("Current password is required"),
    body("newPassword").isString().isLength({ min: 8, max: 128 }).withMessage("New password must be between 8 and 128 characters"),
  ],
  validate,
  changePassword,
);
router.post(
  "/teachers",
  protect,
  authorize("teachers", "create", { legacyRoles: ["admin"] }),
  createTeacher,
);
router.get(
  "/teachers",
  protect,
  authorize("teachers", "view", { legacyRoles: ["admin"] }),
  getTeachers,
);
router.delete(
  "/teachers/:id",
  protect,
  authorize("teachers", "delete", { legacyRoles: ["admin"] }),
  deleteTeacher,
);

router.post("/forgot-password", forgotPassword);
router.post("/reset-password/:token", resetPassword);

module.exports = router;
