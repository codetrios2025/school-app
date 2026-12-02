require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/User");
const Role = require("../models/Role");
const { seedSystemRoles } = require("../seeds/roleSeed");
const { LEGACY_ROLE_TO_SYSTEM_ROLE } = require("../constants/rolePermissions");

const parseSuperAdminEmail = () => {
  const argument = process.argv.find((value) =>
    value.startsWith("--super-admin="),
  );
  const email = argument?.slice("--super-admin=".length).trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(
      "Provide an existing admin account with --super-admin=email@example.com",
    );
  }
  return email;
};

const run = async () => {
  try {
    const superAdminEmail = parseSuperAdminEmail();
    await mongoose.connect(process.env.MONGO_URI);

    const superAdminUser = await User.findOne({ email: superAdminEmail })
      .select("role roleId");
    if (!superAdminUser || superAdminUser.role !== "admin") {
      throw new Error(
        `The Super Admin account ${superAdminEmail} must exist with the legacy admin role`,
      );
    }

    const roles = await seedSystemRoles();
    const rolesByName = new Map(roles.map((role) => [role.name, role]));
    const superAdminRole = rolesByName.get("Super Admin");
    if (
      superAdminUser.roleId &&
      String(superAdminUser.roleId) !== String(superAdminRole._id)
    ) {
      throw new Error(
        `${superAdminEmail} already has a different roleId; refusing to overwrite it`,
      );
    }

    if (!superAdminUser.roleId) {
      superAdminUser.roleId = superAdminRole._id;
      await superAdminUser.save();
    }

    const migrated = {};
    for (const [legacyRole, systemRoleName] of Object.entries(
      LEGACY_ROLE_TO_SYSTEM_ROLE,
    )) {
      const role = rolesByName.get(systemRoleName);
      const filter = { role: legacyRole, roleId: null };
      if (legacyRole === "admin") {
        filter.email = { $ne: superAdminEmail };
      }
      const result = await User.updateMany(filter, { $set: { roleId: role._id } });
      migrated[legacyRole] = result.modifiedCount;
    }

    console.log(
      `Role migration complete. Promoted ${superAdminEmail} to Super Admin;`,
      "backfilled missing roleId values:",
      migrated,
    );
  } catch (error) {
    console.error("Role migration failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
