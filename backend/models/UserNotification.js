const mongoose = require("mongoose");

const userNotificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    recipientType: {
      type: String,
      enum: ["tenant", "platform"],
      default: "tenant",
      required: true,
    },
    category: {
      type: String,
      enum: [
        "announcement",
        "fees",
        "exam",
        "assignment",
        "attendance",
        "support",
        "plan_request",
        "admissions",
        "certificates",
        "id_cards",
        "leave",
        "payroll",
        "library",
        "transport",
        "staff_attendance",
        "system",
      ],
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    message: { type: String, required: true, trim: true, maxlength: 10000 },
    link: { type: String, trim: true, maxlength: 500, default: "" },
    isRead: { type: Boolean, default: false, index: true },
    organizationId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  },
  { timestamps: true, tenantScope: false },
);

userNotificationSchema.index({ userId: 1, recipientType: 1, createdAt: -1 });
userNotificationSchema.index({ userId: 1, recipientType: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.model("UserNotification", userNotificationSchema);
