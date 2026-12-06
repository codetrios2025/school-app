const express = require("express");
const { getMine, listAvailablePlans, requestPlanChange } = require("../controllers/subscriptionController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();
router.get("/plans", protect, authorize("my_subscription", "view"), listAvailablePlans);
router.get("/mine", protect, authorize("my_subscription", "view"), getMine);
router.post("/request-plan-change", protect, authorize("my_subscription", "create"), requestPlanChange);
module.exports = router;
