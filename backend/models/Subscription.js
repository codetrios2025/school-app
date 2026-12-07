const mongoose = require("mongoose");

const subscriptionSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", required: true },
    status: {
      type: String,
      enum: ["trial", "active", "past_due", "suspended", "cancelled"],
      default: "trial",
      index: true,
    },
    startDate: { type: Date, required: true, default: Date.now },
    endDate: { type: Date, required: true },
    trialEndsAt: Date,
    renewsAt: Date,
    cancelAtPeriodEnd: { type: Boolean, default: false },
    extraBranches: { type: Number, min: 0, max: 10000, default: 0 },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "PlatformUser" },
  },
  { timestamps: true, tenantScope: false },
);

subscriptionSchema.index({ organizationId:  1, createdAt: -1 });

module.exports = mongoose.model("Subscription", subscriptionSchema);
