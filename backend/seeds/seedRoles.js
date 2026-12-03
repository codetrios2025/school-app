require("dotenv").config();
require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const { seedSystemRoles } = require("./roleSeed");

const run = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const roles = await seedSystemRoles();
    console.log(`Seeded ${roles.length} system roles.`);
  } catch (error) {
    console.error("Unable to seed system roles:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
