const mongoose = require("mongoose");

const stageHistorySchema = new mongoose.Schema(
  {
    from: { type: String, trim: true, default: "" },
    to: { type: String, required: true, trim: true },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const enquirySchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    childName: { type: String, required: true, trim: true, maxlength: 100 },
    dateOfBirth: { type: Date, required: true },
    gender: { type: String, enum: ["male", "female", "other"], default: "other" },
    classApplyingFor: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true, index: true },
    parentName: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
    source: { type: String, enum: ["walk-in", "phone", "website", "referral", "social media", "other"], default: "other" },
    notes: { type: String, trim: true, maxlength: 4000, default: "" },
    message: { type: String, trim: true, maxlength: 2000, default: "" },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    stage: {
      type: String,
      enum: ["New", "Contacted", "Visit scheduled", "Applied", "Documents pending", "Test or interview", "Approved", "Waitlisted", "Rejected", "Admitted", "Lost"],
      default: "New",
      index: true,
    },
    stageHistory: { type: [stageHistorySchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true },
);

enquirySchema.index({ organizationId: 1, branchId: 1, academicYearId: 1, stage: 1, createdAt: -1 });
enquirySchema.index({ organizationId: 1, branchId: 1, academicYearId: 1, phone: 1, dateOfBirth: 1 });

module.exports = mongoose.model("Enquiry", enquirySchema);
