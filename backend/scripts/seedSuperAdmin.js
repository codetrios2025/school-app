const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const mongoose = require("mongoose");
const PlatformUser = require("../models/PlatformUser");
const {
  PASSWORD_POLICY_MESSAGE,
  isStrongPlatformPassword,
} = require("../utils/platformPasswordPolicy");

const run = async () => {
  const { MONGO_URI } = process.env;
  const SUPERADMIN_NAME = process.env.SUPER_ADMIN_NAME || process.env.SUPERADMIN_NAME;
  const SUPERADMIN_EMAIL = process.env.SUPER_ADMIN_EMAIL || process.env.SUPERADMIN_EMAIL;
  const SUPERADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD || process.env.SUPERADMIN_PASSWORD;
  const missing = [
    ["MONGO_URI", MONGO_URI],
    ["SUPER_ADMIN_NAME", SUPERADMIN_NAME],
    ["SUPER_ADMIN_EMAIL", SUPERADMIN_EMAIL],
    ["SUPER_ADMIN_PASSWORD", SUPERADMIN_PASSWORD],
  ]
    .filter(([, value]) => !value?.trim())
    .map(([name]) => name);
  if (missing.length) {
    throw new Error(`Missing required .env setting(s): ${missing.join(", ")}`);
  }
  if (!isStrongPlatformPassword(SUPERADMIN_PASSWORD)) {
    throw new Error(PASSWORD_POLICY_MESSAGE);
  }

  const email = SUPERADMIN_EMAIL.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("SUPER_ADMIN_EMAIL must be a valid email address.");
  }

  await mongoose.connect(MONGO_URI);
  const existing = await PlatformUser.findOne({ email });
  if (existing) {
    if (existing.role !== "super_admin") {
      throw new Error(
        "That email already belongs to a non-Super Admin platform account; no changes were made.",
      );
    }
    if (process.argv.includes("--reset-password")) {
      existing.password = SUPERADMIN_PASSWORD;
      existing.mustChangePassword = true;
      await existing.save();
      console.log(`Super Admin ${email} password reset; password change is required at next login.`);
      return;
    }
    console.log(`Super Admin ${email} already exists; no changes were made.`);
    return;
  }

  const user = await PlatformUser.create({
    name: SUPERADMIN_NAME.trim(),
    email,
    password: SUPERADMIN_PASSWORD,
    role: "super_admin",
    permissions: ["*"],
    status: "active",
    mustChangePassword: true,
  });
  console.log(`Created Super Admin ${user.email}; password change is required at first login.`);
};

run()
  .catch((error) => {
    const configuredPassword = process.env.SUPER_ADMIN_PASSWORD || process.env.SUPERADMIN_PASSWORD;
    const safeMessage = configuredPassword
      ? String(error.message || "Unknown error").replace(
          configuredPassword,
          "[redacted]",
        )
      : error.message;
    console.error("Super Admin seed failed:", safeMessage);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
