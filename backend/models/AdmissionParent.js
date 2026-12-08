const mongoose = require("mongoose");

const admissionParentSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: "AdmissionApplication", required: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", default: null, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
    address: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

admissionParentSchema.index({ organizationId: 1, branchId: 1, academicYearId: 1, applicationId: 1 }, { unique: true });

module.exports = mongoose.model("AdmissionParent", admissionParentSchema);
