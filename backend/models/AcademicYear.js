const mongoose = require("mongoose");

const academicYearSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      default: null,
      index: true,
    },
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
    isCanonical: { type: Boolean, default: true, required: true },
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
  },
  { timestamps: true, tenantBranchScoped: false },
);

academicYearSchema.index(
  { organizationId: 1, name: 1 },
  {
    unique: true,
    partialFilterExpression: { isCanonical: true, organizationId: { $type: "objectId" } },
    name: "unique_canonical_academic_year_per_organization",
  },
);
academicYearSchema.index(
  { organizationId: 1, isCurrent: 1 },
  {
    unique: true,
    partialFilterExpression: { isCurrent: true, isCanonical: true, organizationId: { $type: "objectId" } },
    name: "one_current_academic_year_per_organization",
  },
);

module.exports = mongoose.model("AcademicYear", academicYearSchema);
