const mongoose = require("mongoose");

const libraryStocktakeSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["open", "closed"], default: "open", index: true },
    expectedCopyIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "LibraryCopy" }],
    foundCopyIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "LibraryCopy" }],
    closedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

libraryStocktakeSchema.index({ organizationId: 1, branchId: 1, status: 1 });

module.exports = mongoose.model("LibraryStocktake", libraryStocktakeSchema);
