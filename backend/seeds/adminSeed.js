require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const User = require("../models/User");
const Role = require("../models/Role");
const { seedSystemRoles } = require("./roleSeed");

// 🔗 DB Connection
const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("DB Connected for seeding");
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
};

// 🌱 Seed Admin
const seedAdmin = async () => {
  try {
    await seedSystemRoles();
    const superAdminRole = await Role.findOne({
      name: "Super Admin",
      schoolId: null,
      isSystem: true,
    });
    const existingAdmin = await User.findOne({ email: "admin@gmail.com" });

    if (existingAdmin) {
      if (existingAdmin.role !== "admin") {
        throw new Error("admin@gmail.com must have the legacy admin role");
      }
      existingAdmin.roleId = superAdminRole._id;
      await existingAdmin.save();
      console.log("✅ Existing admin linked to the Super Admin role");
      process.exit();
    }

    const hashedPassword = await bcrypt.hash("Admin@123", 12);

    const admin = new User({
      name: "Super Admin",
      email: "admin@gmail.com",
      password: "Admin@123",
      role: "admin",
      roleId: superAdminRole._id,
    });

    await admin.save();

    console.log("✅ Admin user created successfully");
    process.exit();
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
};

// Run
connectDB().then(seedAdmin);
