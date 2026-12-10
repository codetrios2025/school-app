const mongoose = require("mongoose");

const auditEntrySchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    actorName: { type: String, trim: true, maxlength: 120, default: "System" },
    actorRole: { type: String, trim: true, maxlength: 60, default: "" },
    action: {
      type: String,
      enum: ["create", "read", "update", "delete", "login", "logout", "failed_login", "export", "restore", "publish", "role_change", "password_reset", "impersonation", "issue", "approve", "reject", "review", "cancel", "download"],
      required: true,
      index: true,
    },
    module: { type: String, required: true, trim: true, maxlength: 80, index: true },
    entityType: { type: String, trim: true, maxlength: 100, default: "" },
    entityId: { type: String, trim: true, maxlength: 100, default: "" },
    summary: { type: String, required: true, trim: true, maxlength: 500 },
    before: { type: mongoose.Schema.Types.Mixed, default: null },
    after: { type: mongoose.Schema.Types.Mixed, default: null },
    ipAddress: { type: String, trim: true, maxlength: 80, default: "" },
    userAgent: { type: String, trim: true, maxlength: 500, default: "" },
    createdAt: { type: Date, default: Date.now, immutable: true, index: true },
  },
  { versionKey: false, tenantScope: false },
);

auditEntrySchema.index({ organizationId:  1, branchId: 1, createdAt: -1 });
auditEntrySchema.pre(["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete"], function rejectAuditMutation() {
  const error = new Error("Audit entries are append-only and cannot be changed or deleted");
  error.status = 405;
  throw error;
});
auditEntrySchema.pre("save", function rejectAuditRewrite() {
  if (!this.isNew) {
    const error = new Error("Audit entries are append-only and cannot be changed or deleted");
    error.status = 405;
    throw error;
  }
});

module.exports = mongoose.model("AuditEntry", auditEntrySchema);
