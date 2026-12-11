const mongoose = require("mongoose");

const libraryAccessionCounterSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    key: { type: String, required: true, default: "copy" },
    sequence: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true },
);

libraryAccessionCounterSchema.index(
  { organizationId: 1, branchId: 1, key: 1 },
  { unique: true, name: "unique_library_counter_per_branch" },
);

module.exports = mongoose.model("LibraryAccessionCounter", libraryAccessionCounterSchema);
