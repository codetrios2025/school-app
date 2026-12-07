const mongoose = require("mongoose");

const alertSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    enabled: { type: Boolean, default: true },
    channels: { type: [String], enum: ["inApp", "email", "sms", "whatsapp"], default: ["inApp", "email"] },
    body: { type: String, trim: true, maxlength: 10000, default: "" },
  },
  { _id: false },
);

const communicationSettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    alerts: { type: [alertSettingSchema], default: [] },
  },
  { timestamps: true },
);

communicationSettingsSchema.index({ organizationId: 1, branchId: 1 }, { unique: true });

module.exports = mongoose.model("CommunicationSettings", communicationSettingsSchema);
