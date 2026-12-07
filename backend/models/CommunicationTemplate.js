const mongoose = require("mongoose");

const communicationTemplateSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    channel: { type: String, enum: ["email", "sms", "whatsapp"], required: true },
    subject: { type: String, trim: true, maxlength: 160, default: "" },
    body: { type: String, required: true, trim: true, maxlength: 10000 },
    isSystem: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

communicationTemplateSchema.index(
  { organizationId: 1, branchId: 1, name: 1, channel: 1 },
  { unique: true },
);

module.exports = mongoose.model("CommunicationTemplate", communicationTemplateSchema);
