const mongoose = require("mongoose");

const admissionSeatCapacitySchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    classId: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true, index: true },
    capacity: { type: Number, required: true, min: 0 },
    occupiedSeats: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true },
);

admissionSeatCapacitySchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, classId: 1 },
  { unique: true },
);

module.exports = mongoose.model("AdmissionSeatCapacity", admissionSeatCapacitySchema);
