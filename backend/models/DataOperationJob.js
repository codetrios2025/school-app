const mongoose = require("mongoose");

const dataOperationJobSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", default: null, index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    requestedByPlatform: { type: mongoose.Schema.Types.ObjectId, ref: "PlatformUser", default: null },
    kind: { type: String, enum: ["export", "backup", "restore"], required: true, index: true },
    status: { type: String, enum: ["queued", "running", "ready", "failed"], default: "queued", index: true },
    dataset: { type: String, trim: true, default: "" },
    format: { type: String, enum: ["csv", "xlsx", "zip"], default: "csv" },
    filters: { type: mongoose.Schema.Types.Mixed, default: {} },
    filePath: { type: String, default: "" },
    fileName: { type: String, default: "" },
    fileSize: { type: Number, default: 0 },
    checksum: { type: String, default: "" },
    expiresAt: { type: Date, default: null, index: true },
    manifest: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: String, default: "" },
    mode: { type: String, enum: ["merge", "replace"], default: "merge" },
    preview: { type: mongoose.Schema.Types.Mixed, default: null },
    completedAt: Date,
  },
  { timestamps: true, tenantScope: false },
);

dataOperationJobSchema.index({ organizationId: 1, branchId: 1, createdAt: -1 });
dataOperationJobSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model("DataOperationJob", dataOperationJobSchema);
