const express = require("express");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const { protectPlatform } = require("../middleware/authMiddleware");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const controller = require("../controllers/platformAuthController");

const router = express.Router();
const loginWindowMs = 15 * 60 * 1000;
const limitMessage = {
  success: false,
  message: "Too many sign-in attempts. Platform login is temporarily locked; try again in 15 minutes.",
};

const recordLimitedAttempt = async (req, res) => {
  try {
    await controller.recordRateLimitedLogin(req);
  } catch (error) {
    console.error("Unable to audit rate-limited platform login:", error.message);
  }
  return res.status(429).json(limitMessage);
};

const ipLoginLimiter = rateLimit({
  windowMs: loginWindowMs,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: recordLimitedAttempt,
});

const emailLoginLimiter = rateLimit({
  windowMs: loginWindowMs,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase().slice(0, 254)
        : "";
    return `${ipKeyGenerator(req.ip)}:${email}`;
  },
  handler: recordLimitedAttempt,
});

router.post("/login", ipLoginLimiter, emailLoginLimiter, controller.login);
router.post("/change-password", protectPlatform, controller.changePassword);

module.exports = router;
