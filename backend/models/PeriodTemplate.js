const mongoose = require("mongoose");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const PERIOD_TYPES = ["class", "break", "lunch", "assembly"];

const periodSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 40, default: "" },
    startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    type: { type: String, enum: PERIOD_TYPES, required: true, default: "class" },
    order: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

const periodTemplateSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    workingDays: {
      type: [{ type: String, enum: DAYS }],
      required: true,
      validate: [(days) => days.length > 0, "Select at least one working day"],
    },
    periods: {
      type: [periodSchema],
      required: true,
      validate: [(periods) => periods.length > 0, "Add at least one period"],
    },
    isDefault: { type: Boolean, default: false, required: true },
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

periodTemplateSchema.index(
  { schoolId: 1, academicYearId: 1, name: 1 },
  { unique: true, name: "unique_period_template_per_year" },
);
periodTemplateSchema.index(
  { schoolId: 1, academicYearId: 1, isDefault: 1 },
  {
    unique: true,
    partialFilterExpression: { isDefault: true },
    name: "one_default_period_template_per_year",
  },
);

module.exports = mongoose.model("PeriodTemplate", periodTemplateSchema);
