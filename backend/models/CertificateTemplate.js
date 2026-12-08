const mongoose = require("mongoose");
const { CERTIFICATE_TYPE_KEYS } = require("../constants/certificates");

const certificateTemplateSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    type: { type: String, enum: CERTIFICATE_TYPE_KEYS, required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    bodyText: { type: String, required: true, maxlength: 10000 },
    header: {
      showLogo: { type: Boolean, default: true },
      showSchoolName: { type: Boolean, default: true },
      showAddress: { type: Boolean, default: true },
    },
    footer: {
      showSignature: { type: Boolean, default: true },
      showSeal: { type: Boolean, default: true },
      principalLabel: { type: String, trim: true, maxlength: 80, default: "Principal" },
    },
    paper: {
      size: { type: String, enum: ["A4"], default: "A4" },
      orientation: { type: String, enum: ["portrait"], default: "portrait" },
    },
    feeAmount: { type: Number, min: 0, default: 0 },
    numberPrefix: { type: String, trim: true, uppercase: true, maxlength: 20 },
    startNumber: { type: Number, min: 1, default: 1 },
    numberPadding: { type: Number, min: 1, max: 10, default: 4 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

certificateTemplateSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, type: 1 },
  { unique: true },
);

module.exports = mongoose.model("CertificateTemplate", certificateTemplateSchema);
