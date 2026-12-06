const mongoose = require("mongoose");

const moduleOverrideSchema = new mongoose.Schema(
  {
    module: { type: String, required: true, trim: true },
    enabled: { type: Boolean, required: true },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "PlatformUser" },
  },
  { _id: false },
);

const organizationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 80 },
    type: { type: String, enum: ["group", "independent"], default: "independent" },
    contactName: { type: String, trim: true, maxlength: 100 },
    contactEmail: { type: String, trim: true, lowercase: true, maxlength: 254 },
    contactPhone: { type: String, trim: true, maxlength: 30 },
    logoUrl: { type: String, trim: true, maxlength: 500 },
    deletedAt: { type: Date, default: null, index: true },
    status: {
      type: String,
      enum: ["active", "suspended"],
      default: "active",
      index: true,
    },
    moduleOverrides: { type: [moduleOverrideSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "PlatformUser" },
  },
  { timestamps: true, tenantScope: false },
);

organizationSchema.index({ slug: 1 }, { unique: true });

module.exports = mongoose.model("Organization", organizationSchema);
