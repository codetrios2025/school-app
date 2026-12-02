const mongoose = require("mongoose");

const substitutionSchema = new mongoose.Schema(
  {
    date: { type: Date, required: true, index: true },
    timetableEntryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TimetableEntry",
      required: true,
      index: true,
    },
    periodOrder: { type: Number, required: true, min: 1 },
    originalTeacherId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    substituteTeacherId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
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

substitutionSchema.index(
  { schoolId: 1, academicYearId: 1, date: 1, timetableEntryId: 1 },
  { unique: true, name: "one_substitution_per_entry_date" },
);
substitutionSchema.index(
  { schoolId: 1, academicYearId: 1, date: 1, substituteTeacherId: 1, periodOrder: 1 },
  { unique: true, name: "one_substitute_per_period_date" },
);

module.exports = mongoose.model("Substitution", substitutionSchema);
