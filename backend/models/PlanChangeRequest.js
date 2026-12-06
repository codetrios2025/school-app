const mongoose = require("mongoose");

const planChangeRequestSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: "Subscription", required: true, index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    currentPlanId: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", required: true },
    requestedPlanId: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", required: true },
    preferredStartDate: { type: Date },
    note: { type: String, trim: true, maxlength: 2000, default: "" },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    ticketId: { type: mongoose.Schema.Types.ObjectId, ref: "SupportTicket" },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "PlatformUser" },
    decidedAt: Date,
    reason: { type: String, trim: true, maxlength: 2000, default: "" },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "PlatformUser" },
    reviewedAt: Date,
    decisionNote: { type: String, trim: true, maxlength: 2000, default: "" },
  },
  { timestamps: true, tenantScope: false },
);

planChangeRequestSchema.index(
  { subscriptionId: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } },
);

module.exports = mongoose.model("PlanChangeRequest", planChangeRequestSchema);
