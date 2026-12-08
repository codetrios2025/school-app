const mongoose = require("mongoose");

const admissionFeeOptionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    classId: { type: mongoose.Schema.Types.ObjectId, ref: "Class", default: null },
    amount: { type: Number, required: true, min: 0 },
    required: { type: Boolean, default: true },
    invoiceOnApplication: { type: Boolean, default: false },
    description: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { _id: true },
);

const admissionsSettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    publicEnquiryEnabled: { type: Boolean, default: false },
    admissionNumberPrefix: { type: String, trim: true, uppercase: true, maxlength: 20, default: "ADM" },
    nextAdmissionSequence: { type: Number, min: 1, default: 1 },
    admissionFeeOptions: { type: [admissionFeeOptionSchema], default: [] },
    seatOverrideReasonsRequired: { type: Boolean, default: true },
  },
  { timestamps: true },
);

admissionsSettingsSchema.index({ organizationId: 1, branchId: 1, academicYearId: 1 }, { unique: true });

module.exports = mongoose.model("AdmissionsSettings", admissionsSettingsSchema);
