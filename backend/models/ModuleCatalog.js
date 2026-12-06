const mongoose = require("mongoose");

const moduleCatalogSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    group: { type: String, trim: true, maxlength: 80, default: "School" },
    category: { type: String, trim: true, maxlength: 80, default: "School" },
    order: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["enabled", "disabled", "coming_soon"],
      default: "enabled",
      index: true,
    },
    defaultEnabled: { type: Boolean, default: true },
    comingSoon: { type: Boolean, default: false, index: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true, tenantScope: false },
);

module.exports = mongoose.model("ModuleCatalog", moduleCatalogSchema);
