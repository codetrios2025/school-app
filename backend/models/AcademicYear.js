const mongoose = require("mongoose");

const academicYearSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 20 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    isCurrent: { type: Boolean, default: false, required: true },
    status: {
      type: String,
      enum: ["upcoming", "active", "closed"],
      default: "upcoming",
      required: true,
    },
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
  },
  { timestamps: true },
);

academicYearSchema.index(
  { schoolId: 1, name: 1 },
  { unique: true, name: "unique_academic_year_per_school" },
);
academicYearSchema.index(
  { schoolId: 1, isCurrent: 1 },
  {
    unique: true,
    partialFilterExpression: { isCurrent: true },
    name: "one_current_academic_year_per_school",
  },
);

module.exports = mongoose.model("AcademicYear", academicYearSchema);
