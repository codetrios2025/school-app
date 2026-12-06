const mongoose = require("mongoose");

const feeConcessionSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    schoolId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    feeHead: { type: String, trim: true, maxlength: 100, default: "" },
    discountType: { type: String, enum: ["percent", "fixed"], required: true },
    value: { type: Number, required: true, min: 0.01 },
    reason: { type: String, trim: true, required: true, maxlength: 500 },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    isActive: { type: Boolean, default: true, required: true },
  },
  { timestamps: true },
);

feeConcessionSchema.index({ studentId: 1, academicYearId: 1, isActive: 1 });

module.exports = mongoose.model("FeeConcession", feeConcessionSchema);
