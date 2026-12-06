const express = require("express");
const { param } = require("express-validator");
const {
  assignBranchUser,
  createMine,
  listBranchUsers,
  listMine,
  removeBranchUser,
  resetBranchUserPassword,
  updateMine,
} = require("../controllers/branchController");
const { protect, authorize } = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");

const router = express.Router();
router.get("/mine", protect, authorize("branches", "view"), listMine);
router.post("/", protect, authorize("branches", "create"), createMine);
router.get("/:id/users", protect, authorize("branches", "view"), param("id").isMongoId(), validate, listBranchUsers);
router.post("/:id/users/:userId", protect, authorize("branches", "edit"), [param("id").isMongoId(), param("userId").isMongoId()], validate, assignBranchUser);
router.delete("/:id/users/:userId", protect, authorize("branches", "edit"), [param("id").isMongoId(), param("userId").isMongoId()], validate, removeBranchUser);
router.post("/:id/users/:userId/reset-password", protect, authorize("branches", "edit"), [param("id").isMongoId(), param("userId").isMongoId()], validate, resetBranchUserPassword);
router.patch("/:id", protect, authorize("branches", "edit"), updateMine);

module.exports = router;
