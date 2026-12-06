const mongoose = require("mongoose");

const ticketMessageSchema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, required: true },
    authorName: { type: String, required: true, trim: true, maxlength: 100 },
    authorType: { type: String, enum: ["tenant", "platform"], required: true },
    body: { type: String, required: true, trim: true, maxlength: 10000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true, timestamps: false },
);

const supportTicketSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "PlatformUser", default: null, index: true },
    planChangeRequestId: { type: mongoose.Schema.Types.ObjectId, ref: "PlanChangeRequest", default: null, index: true },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    priority: { type: String, enum: ["low", "normal", "high", "urgent"], default: "normal" },
    category: { type: String, required: true, trim: true, maxlength: 80 },
    status: { type: String, enum: ["open", "in_progress", "resolved", "closed"], default: "open", index: true },
    messages: { type: [ticketMessageSchema], default: [] },
  },
  { timestamps: true },
);

module.exports = mongoose.model("SupportTicket", supportTicketSchema);
