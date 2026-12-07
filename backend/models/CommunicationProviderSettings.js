const mongoose = require("mongoose");

const communicationProviderSettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    emailFromName: { type: String, trim: true, maxlength: 100, default: "" },
    emailFrom: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
    smtpHost: { type: String, trim: true, maxlength: 200, default: "" },
    smtpPort: { type: Number, min: 1, max: 65535, default: null },
    smtpUsername: { type: String, trim: true, maxlength: 254, default: "" },
    smtpPasswordEncrypted: { type: String, select: false, default: "" },
    smsSenderId: { type: String, trim: true, uppercase: true, maxlength: 20, default: "" },
    smsAccountSidEncrypted: { type: String, select: false, default: "" },
    smsAuthTokenEncrypted: { type: String, select: false, default: "" },
    dltEntityId: { type: String, trim: true, maxlength: 40, default: "" },
    smsTemplateId: { type: String, trim: true, maxlength: 40, default: "" },
    whatsappFrom: { type: String, trim: true, maxlength: 40, default: "" },
    whatsappTemplateId: { type: String, trim: true, maxlength: 40, default: "" },
  },
  { timestamps: true },
);

communicationProviderSettingsSchema.index({ organizationId: 1, branchId: 1 }, { unique: true });

module.exports = mongoose.model("CommunicationProviderSettings", communicationProviderSettingsSchema);
