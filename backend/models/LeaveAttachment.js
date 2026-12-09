const mongoose = require("mongoose");

const leaveAttachmentSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    requestId: { type: mongoose.Schema.Types.ObjectId, ref: "LeaveRequest", required: true, index: true },
    originalName: { type: String, trim: true, required: true, maxlength: 255 },
    mimeType: { type: String, enum: ["application/pdf", "image/jpeg", "image/png"], required: true },
    content: { type: Buffer, required: true, select: false },
  },
  { timestamps: true },
);

leaveAttachmentSchema.index(
  { organizationId: 1, branchId: 1, requestId: 1 },
  { unique: true, name: "unique_leave_attachment_request" },
);

module.exports = mongoose.model("LeaveAttachment", leaveAttachmentSchema);
