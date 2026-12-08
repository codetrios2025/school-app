const mongoose = require("mongoose");

const followUpSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    enquiryId: { type: mongoose.Schema.Types.ObjectId, ref: "Enquiry", required: true, index: true },
    applicationId: { type: mongoose.Schema.Types.ObjectId, ref: "AdmissionApplication", default: null, index: true },
    dueAt: { type: Date, required: true, index: true },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
    nextFollowUpAt: { type: Date, default: null },
    done: { type: Boolean, default: false, index: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    remindedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

followUpSchema.index({ organizationId: 1, branchId: 1, academicYearId: 1, done: 1, dueAt: 1 });

module.exports = mongoose.model("AdmissionFollowUp", followUpSchema);
