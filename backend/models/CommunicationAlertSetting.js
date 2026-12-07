const mongoose = require("mongoose");

const communicationAlertSettingSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    key: { type: String, required: true, trim: true },
    enabled: { type: Boolean, default: false },
    channels: { type: [String], enum: ["inApp", "email", "sms", "whatsapp"], default: ["inApp", "email"] },
    body: { type: String, trim: true, maxlength: 10000, default: "" },
  },
  { timestamps: true },
);

communicationAlertSettingSchema.index(
  { organizationId: 1, branchId: 1, key: 1 },
  { unique: true, name: "one_communication_alert_per_tenant_key" },
);

module.exports = mongoose.model("CommunicationAlertSetting", communicationAlertSettingSchema);
