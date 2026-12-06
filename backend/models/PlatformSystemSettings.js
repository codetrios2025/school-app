const mongoose = require("mongoose");

const platformSystemSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "platform", unique: true },
    platformName: { type: String, trim: true, maxlength: 120, default: "School Platform" },
    platformLogoUrl: { type: String, trim: true, maxlength: 500 },
    defaultTrialDays: { type: Number, min: 0, max: 365, default: 14 },
    gstPercent: { type: Number, min: 0, max: 100, default: 18 },
    invoicePrefix: { type: String, trim: true, maxlength: 20, default: "SCH" },
    paymentBankDetails: { type: String, trim: true, maxlength: 2000, default: "" },
    paymentUpiId: { type: String, trim: true, maxlength: 120, default: "" },
    paymentContact: { type: String, trim: true, maxlength: 500, default: "" },
    maintenanceMode: { type: Boolean, default: false },
  },
  { timestamps: true, tenantScope: false },
);

module.exports = mongoose.model("PlatformSystemSettings", platformSystemSettingsSchema);
