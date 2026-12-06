const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const platformUserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60, match: /^[\p{L} .'-]{2,60}$/u },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    password: { type: String, required: true, minlength: 8, select: false },
    role: { type: String, enum: ["super_admin", "support", "billing"], required: true, index: true },
    permissions: [{ type: String, trim: true }],
    status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
    mustChangePassword: { type: Boolean, default: true, required: true },
    lastLoginAt: Date,
  },
  { timestamps: true, tenantScope: false },
);

platformUserSchema.pre("save", async function hashPlatformPassword() {
  if (this.isModified("password")) this.password = await bcrypt.hash(this.password, 12);
});

platformUserSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

module.exports = mongoose.model("PlatformUser", platformUserSchema);
