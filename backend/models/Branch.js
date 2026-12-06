const mongoose = require("mongoose");

const branchSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 80 },
    address: { type: String, trim: true, maxlength: 500 },
    phone: { type: String, trim: true, maxlength: 30 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    logo: {
      originalName: { type: String, trim: true, maxlength: 255 },
      filename: { type: String, trim: true, maxlength: 100 },
      mimeType: {
        type: String,
        enum: ["image/jpeg", "image/png", "image/webp"],
      },
      size: { type: Number, min: 1, max: 2097152 },
    },
    status: { type: String, enum: ["active", "inactive", "suspended"], default: "active", index: true },
    isMain: { type: Boolean, default: false },
    legacySchoolIds: [{ type: mongoose.Schema.Types.ObjectId }],
  },
  { timestamps: true, tenantScope: false },
);

branchSchema.index({ organizationId: 1, slug: 1 }, { unique: true });
branchSchema.index(
  { organizationId: 1, isMain: 1 },
  { unique: true, partialFilterExpression: { isMain: true } },
);

module.exports = mongoose.model("Branch", branchSchema);
