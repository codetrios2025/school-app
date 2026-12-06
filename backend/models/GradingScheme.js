const mongoose = require("mongoose");

const gradeRangeSchema = new mongoose.Schema(
  {
    grade: { type: String, required: true, trim: true, maxlength: 12 },
    minPercentage: { type: Number, required: true, min: 0, max: 100 },
    maxPercentage: { type: Number, required: true, min: 0, max: 100 },
    gradePoint: { type: Number, required: true, min: 0, max: 10 },
  },
  { _id: false },
);

const gradingSchemeSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    ranges: {
      type: [gradeRangeSchema],
      validate: {
        validator: (ranges) => ranges.length > 0,
        message: "Add at least one grade range",
      },
    },
    passPercentage: { type: Number, required: true, min: 0, max: 100, default: 33 },
    isDefault: { type: Boolean, default: false },
    schoolId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    academicYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicYear",
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);

gradingSchemeSchema.index(
  { schoolId: 1, academicYearId: 1, name: 1 },
  { unique: true, name: "unique_grading_scheme_per_year" },
);
gradingSchemeSchema.index(
  { schoolId: 1, academicYearId: 1, isDefault: 1 },
  {
    unique: true,
    partialFilterExpression: { isDefault: true },
    name: "one_default_grading_scheme_per_year",
  },
);

module.exports = mongoose.model("GradingScheme", gradingSchemeSchema);
