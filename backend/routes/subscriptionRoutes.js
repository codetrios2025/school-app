const express = require("express");
const { getMine } = require("../controllers/subscriptionController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();
router.get("/mine", protect, authorize("subscription", "view"), getMine);
module.exports = router;
