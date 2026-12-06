const mongoose = require("mongoose");

const classSchema = new mongoose.Schema(
  {
    className: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    section: {
      type: String,
      required: true,
      trim: true,
    },
    classTeacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

classSchema.index(
  { organizationId: 1, branchId: 1, className: 1, section: 1 },
  { unique: true },
);

module.exports = mongoose.model("Class", classSchema);
