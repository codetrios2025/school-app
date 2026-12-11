const mongoose = require("mongoose");

const libraryBookSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    title: { type: String, trim: true, required: true, maxlength: 200 },
    author: { type: String, trim: true, maxlength: 160, default: "" },
    isbn: { type: String, trim: true, uppercase: true, maxlength: 32, default: "" },
    publisher: { type: String, trim: true, maxlength: 160, default: "" },
    edition: { type: String, trim: true, maxlength: 80, default: "" },
    language: { type: String, trim: true, maxlength: 80, default: "" },
    category: { type: String, trim: true, maxlength: 100, default: "" },
    subject: { type: String, trim: true, maxlength: 120, default: "" },
    pricePaise: { type: Number, min: 0, default: 0 },
    rack: { type: String, trim: true, maxlength: 80, default: "" },
    coverUrl: { type: String, trim: true, maxlength: 1000, default: "" },
    description: { type: String, trim: true, maxlength: 5000, default: "" },
    referenceOnly: { type: Boolean, default: false },
    notForIssue: { type: Boolean, default: false },
    withdrawnAt: { type: Date, default: null },
    withdrawnBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

libraryBookSchema.index(
  { organizationId: 1, branchId: 1, isbn: 1 },
  {
    unique: true,
    partialFilterExpression: { isbn: { $type: "string", $gt: "" } },
    name: "unique_library_isbn_per_branch",
  },
);
libraryBookSchema.index({ organizationId: 1, branchId: 1, title: 1, author: 1 });

module.exports = mongoose.model("LibraryBook", libraryBookSchema);
