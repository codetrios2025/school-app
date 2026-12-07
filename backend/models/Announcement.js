const mongoose = require("mongoose");

const announcementSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", default: null, index: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    body: { type: String, required: true, trim: true, maxlength: 10000 },
    category: { type: String, enum: ["announcement", "holiday", "school_notice", "automatic"], default: "announcement" },
    audience: { type: mongoose.Schema.Types.Mixed, required: true },
    channels: { type: [String], enum: ["inApp", "email", "sms", "whatsapp"], default: ["inApp"] },
    scheduledAt: { type: Date, default: null, index: true },
    sentAt: { type: Date, default: null },
    status: { type: String, enum: ["draft", "scheduled", "sent", "failed"], default: "draft", index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    alertKey: { type: String, default: null },
    attachment: {
      filename: { type: String, trim: true, maxlength: 100 },
      originalName: { type: String, trim: true, maxlength: 255 },
      mimetype: { type: String, trim: true, maxlength: 100 },
      size: { type: Number, min: 1, max: 10485760 },
    },
  },
  { timestamps: true },
);

announcementSchema.index({ organizationId: 1, branchId: 1, createdAt: -1 });
announcementSchema.index(
  { organizationId: 1, branchId: 1, alertKey: 1 },
  { unique: true, partialFilterExpression: { alertKey: { $type: "string" } } },
);

module.exports = mongoose.model("Announcement", announcementSchema);
