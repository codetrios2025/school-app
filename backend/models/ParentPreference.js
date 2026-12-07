const mongoose = require("mongoose");

const parentPreferenceSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    optedOutChannels: { type: [String], enum: ["email", "sms", "whatsapp"], default: [] },
  },
  { timestamps: true },
);

parentPreferenceSchema.index({ organizationId: 1, branchId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model("ParentPreference", parentPreferenceSchema);
