const express = require("express");
const controller = require("../controllers/supportController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();
router.use(protect);
router.get("/", authorize("support", "view"), controller.listMine);
router.post("/", authorize("support", "create"), controller.create);
router.get("/:id", authorize("support", "view"), controller.getMine);
router.post("/:id/replies", authorize("support", "create"), controller.replyMine);
router.patch("/:id", authorize("support", "edit"), controller.updateMine);

module.exports = router;
