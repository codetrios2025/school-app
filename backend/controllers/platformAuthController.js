const jwt = require("jsonwebtoken");
const PlatformUser = require("../models/PlatformUser");
const PlatformAuditLog = require("../models/PlatformAuditLog");
const { getPlatformRolePermissions } = require("../services/platformRolePermissions");
const {
  PASSWORD_POLICY_MESSAGE,
  isStrongPlatformPassword,
} = require("../utils/platformPasswordPolicy");

const writeLoginAudit = (req, platformUser, action, reason, statusCode) =>
  PlatformAuditLog.create({
    actorId: platformUser?._id || null,
    actorEmail:
      platformUser?.email ||
      (typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase().slice(0, 254)
        : undefined),
    actorRole: platformUser?.role || "unknown",
    action,
    targetType: "PlatformUser",
    targetId: platformUser ? String(platformUser._id) : "",
    ip: req.ip,
    details: reason ? { reason } : {},
    statusCode: statusCode || (action === "platform.login.success" ? 200 : 401),
  });

exports.recordRateLimitedLogin = (req) =>
  writeLoginAudit(req, null, "platform.login.rate_limited", "rate_limit", 429);

exports.login = async (req, res) => {
  try {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase().slice(0, 254)
        : "";
    const candidatePassword =
      typeof req.body?.password === "string" ? req.body.password : "";
    const password =
      Buffer.byteLength(candidatePassword, "utf8") <= 72 ? candidatePassword : "";
    const platformUser = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ? await PlatformUser.findOne({ email }).select("+password")
      : null;

    if (
      !platformUser ||
      platformUser.status !== "active" ||
      !(await platformUser.comparePassword(password))
    ) {
      await writeLoginAudit(
        req,
        platformUser,
        "platform.login.failed",
        platformUser?.status === "inactive" ? "inactive_account" : "invalid_credentials",
      );
      return res.status(401).json({
        success: false,
        message: "Invalid platform email or password.",
      });
    }

    platformUser.lastLoginAt = new Date();
    await platformUser.save();
    await writeLoginAudit(req, platformUser, "platform.login.success");

    const token = jwt.sign(
      { id: platformUser._id, userType: "platform" },
      process.env.JWT_SECRET,
      { expiresIn: "1d" },
    );
    const permissions = await getPlatformRolePermissions(platformUser.role);
    return res.json({
      success: true,
      token,
      user: {
        id: String(platformUser._id),
        name: platformUser.name,
        email: platformUser.email,
        role: platformUser.role,
        userType: "platform",
        permissions,
        mustChangePassword: platformUser.mustChangePassword !== false,
      },
    });
  } catch (error) {
    console.error("Platform login failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to sign in to the platform right now.",
    });
  }
};

exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
      return res.status(400).json({
        success: false,
        message: "Current and new passwords are required.",
      });
    }
    if (!isStrongPlatformPassword(newPassword)) {
      return res.status(400).json({
        success: false,
        message: PASSWORD_POLICY_MESSAGE,
      });
    }

    const platformUser = await PlatformUser.findById(req.user.id).select("+password");
    if (!platformUser || platformUser.status !== "active") {
      return res.status(403).json({
        success: false,
        message: "This platform account is unavailable.",
      });
    }
    if (!(await platformUser.comparePassword(currentPassword))) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    platformUser.password = newPassword;
    platformUser.mustChangePassword = false;
    await platformUser.save();
    await PlatformAuditLog.create({
      actorId: platformUser._id,
      actorEmail: platformUser.email,
      actorRole: platformUser.role,
      action: "platform.password.changed",
      targetType: "PlatformUser",
      targetId: String(platformUser._id),
      ip: req.ip,
      statusCode: 200,
    });
    return res.json({ success: true, message: "Platform password updated." });
  } catch (error) {
    console.error("Platform password change failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to change the platform password right now.",
    });
  }
};
