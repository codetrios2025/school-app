require("dotenv").config();
const mongoose = require("mongoose");
const { ensurePlatformAdmin } = require("./platformAdminBootstrap");

const run = async () => {
  if (!process.env.MONGO_URI) throw new Error("Set MONGO_URI before seeding");
  await mongoose.connect(process.env.MONGO_URI);
  const result = await ensurePlatformAdmin();
  console.log(`Super Admin bootstrap: ${result.created ? "created" : "skipped"}.`);
};

run()
  .catch((error) => {
    console.error("Platform administrator seed failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
