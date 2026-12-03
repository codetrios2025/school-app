require("dotenv").config();
const mongoose = require("mongoose");
const PlatformUser = require("../models/PlatformUser");

const run = async () => {
  const { MONGO_URI, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD } = process.env;
  if (!MONGO_URI || !PLATFORM_ADMIN_EMAIL || !PLATFORM_ADMIN_PASSWORD) {
    throw new Error("Set MONGO_URI, PLATFORM_ADMIN_EMAIL, and PLATFORM_ADMIN_PASSWORD before seeding");
  }
  if (PLATFORM_ADMIN_PASSWORD.length < 12) {
    throw new Error("PLATFORM_ADMIN_PASSWORD must be at least 12 characters");
  }

  await mongoose.connect(MONGO_URI);
  const email = PLATFORM_ADMIN_EMAIL.trim().toLowerCase();
  const existing = await PlatformUser.findOne({ email }).select("_id");
  if (existing) {
    console.log(`Platform administrator ${email} already exists; no changes made.`);
    return;
  }
  const user = await PlatformUser.create({
    name: process.env.PLATFORM_ADMIN_NAME || "Platform Administrator",
    email,
    password: PLATFORM_ADMIN_PASSWORD,
    role: "super_admin",
    permissions: ["*"],
  });
  console.log(`Created platform administrator ${user.email}.`);
};

run()
  .catch((error) => {
    console.error("Platform administrator seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
