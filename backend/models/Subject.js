const mongoose = require("mongoose");

const subjectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
  },
  { timestamps: true },
);

subjectSchema.index(
  { organizationId: 1, branchId: 1, name: 1 },
  { unique: true },
);

module.exports = mongoose.model("Subject", subjectSchema);
