const PlatformUser = require("../models/PlatformUser");
const {
  PASSWORD_POLICY_MESSAGE,
  isStrongPlatformPassword,
} = require("../utils/platformPasswordPolicy");

const ensurePlatformAdmin = async (environment = process.env) => {
  const existing = await PlatformUser.findOne().select("_id");
  if (existing) return { created: false };

  const email = environment.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = environment.SUPER_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "No platform user exists. Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD before starting the server.",
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("SUPER_ADMIN_EMAIL must be a valid email address.");
  }
  if (!isStrongPlatformPassword(password)) throw new Error(PASSWORD_POLICY_MESSAGE);

  const user = await PlatformUser.create({
    name: environment.SUPER_ADMIN_NAME?.trim() || "Super Admin",
    email,
    password,
    role: "super_admin",
    permissions: ["*"],
    status: "active",
    mustChangePassword: true,
  });
  return { created: true, id: String(user._id) };
};

module.exports = { ensurePlatformAdmin };
