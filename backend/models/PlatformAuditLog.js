const mongoose = require("mongoose");

const platformAuditLogSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "PlatformUser", default: null, index: true },
    actorEmail: { type: String, trim: true, lowercase: true, maxlength: 254 },
    actorRole: { type: String, trim: true, maxlength: 40 },
    action: { type: String, required: true, trim: true, maxlength: 200, index: true },
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", default: null, index: true },
    targetType: { type: String, trim: true, maxlength: 80 },
    targetId: { type: String, trim: true, maxlength: 80 },
    ip: { type: String, trim: true, maxlength: 80 },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
    statusCode: { type: Number },
  },
  { timestamps: true, tenantScope: false },
);

platformAuditLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model("PlatformAuditLog", platformAuditLogSchema);
