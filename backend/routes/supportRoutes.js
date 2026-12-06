const express = require("express");
const controller = require("../controllers/supportController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();
router.use(protect);
router.get("/", authorize("support_tickets", "view"), controller.listMine);
router.post("/", authorize("support_tickets", "create"), controller.create);
router.get("/:id", authorize("support_tickets", "view"), controller.getMine);
router.post("/:id/replies", authorize("support_tickets", "create"), controller.replyMine);
router.patch("/:id", authorize("support_tickets", "edit"), controller.updateMine);

module.exports = router;
