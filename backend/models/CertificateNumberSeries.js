const mongoose = require("mongoose");
const { CERTIFICATE_TYPE_KEYS } = require("../constants/certificates");

const certificateNumberSeriesSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    type: { type: String, enum: CERTIFICATE_TYPE_KEYS, required: true },
    prefix: { type: String, required: true, trim: true, uppercase: true, maxlength: 20 },
    startNumber: { type: Number, required: true, min: 1, default: 1 },
    nextNumber: { type: Number, required: true, min: 1, default: 1 },
    padding: { type: Number, required: true, min: 1, max: 10, default: 4 },
  },
  { timestamps: true },
);

certificateNumberSeriesSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, type: 1 },
  { unique: true },
);

module.exports = mongoose.model("CertificateNumberSeries", certificateNumberSeriesSchema);
