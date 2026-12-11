const mongoose = require("mongoose");

const libraryCopySchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    bookId: { type: mongoose.Schema.Types.ObjectId, ref: "LibraryBook", required: true, index: true },
    accessionNumber: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    condition: { type: String, enum: ["new", "good", "fair", "poor"], default: "good" },
    rack: { type: String, trim: true, maxlength: 80, default: "" },
    status: { type: String, enum: ["available", "issued", "reserved", "lost", "damaged", "withdrawn"], default: "available", index: true },
    notes: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: true },
);

libraryCopySchema.index(
  { organizationId: 1, branchId: 1, accessionNumber: 1 },
  { unique: true, name: "unique_library_accession_per_branch" },
);

module.exports = mongoose.model("LibraryCopy", libraryCopySchema);
