const mongoose = require("mongoose");

const deliveryLogSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", default: null, index: true },
    announcementId: { type: mongoose.Schema.Types.ObjectId, ref: "Announcement", default: undefined, index: true },
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    recipientRole: { type: String, trim: true, maxlength: 40, default: "" },
    recipientKey: { type: String, required: true, maxlength: 320 },
    recipientName: { type: String, trim: true, maxlength: 120, default: "" },
    recipientAddress: { type: String, trim: true, maxlength: 320, default: "" },
    channel: { type: String, enum: ["inApp", "email", "sms", "whatsapp"], required: true, index: true },
    notificationCategory: {
      type: String,
      enum: ["announcement", "fees", "exam", "assignment", "attendance", "staff_attendance", "leave", "support", "plan_request", "certificates", "payroll", "library", "transport", "system"],
      default: "announcement",
    },
    link: { type: String, trim: true, maxlength: 500, default: "" },
    provider: { type: String, trim: true, maxlength: 60, default: "" },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    content: { type: String, required: true, trim: true, maxlength: 10000 },
    status: { type: String, enum: ["queued", "sent", "delivered", "failed"], default: "queued", index: true },
    error: { type: String, trim: true, maxlength: 1000, default: "" },
    info: { type: String, trim: true, maxlength: 500, default: "" },
    retryCount: { type: Number, min: 0, max: 3, default: 0 },
    attempts: { type: Number, min: 0, default: 0 },
    quotaAt: { type: Date, default: Date.now, index: true },
    nextAttemptAt: { type: Date, default: Date.now, index: true },
    lockedAt: { type: Date, default: null, index: true },
    deliveredAt: { type: Date, default: null },
    alertKey: { type: String, default: null },
  },
  { timestamps: true },
);

deliveryLogSchema.index(
  { announcementId: 1, recipientKey: 1, channel: 1 },
  { unique: true, partialFilterExpression: { announcementId: { $type: "objectId" } } },
);
deliveryLogSchema.index(
  { alertKey: 1, recipientKey: 1, channel: 1 },
  { unique: true, partialFilterExpression: { alertKey: { $type: "string" } } },
);
deliveryLogSchema.index({ status: 1, nextAttemptAt: 1, lockedAt: 1 });

module.exports = mongoose.model("DeliveryLog", deliveryLogSchema);
