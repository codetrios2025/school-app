const mongoose = require("mongoose");

const documentSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ["birth_certificate", "transfer_certificate", "photo", "address_proof", "other"], default: "other" },
    originalName: { type: String, required: true, trim: true, maxlength: 255 },
    filename: { type: String, required: true, trim: true, maxlength: 100 },
    mimeType: { type: String, required: true, trim: true, maxlength: 100 },
    size: { type: Number, required: true, min: 1 },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const applicationSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    enquiryId: { type: mongoose.Schema.Types.ObjectId, ref: "Enquiry", required: true, index: true },
    childName: { type: String, required: true, trim: true, maxlength: 100 },
    dateOfBirth: { type: Date, required: true },
    gender: { type: String, enum: ["male", "female", "other"], default: "other" },
    classApplyingFor: { type: mongoose.Schema.Types.ObjectId, ref: "Class", required: true, index: true },
    parentName: { type: String, required: true, trim: true, maxlength: 100 },
    parentPhone: { type: String, required: true, trim: true, maxlength: 30 },
    parentEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    previousSchool: { type: String, trim: true, maxlength: 200, default: "" },
    address: {
      line1: { type: String, trim: true, maxlength: 200, default: "" },
      line2: { type: String, trim: true, maxlength: 200, default: "" },
      city: { type: String, trim: true, maxlength: 100, default: "" },
      state: { type: String, trim: true, maxlength: 100, default: "" },
      country: { type: String, trim: true, maxlength: 100, default: "" },
      pincode: { type: String, trim: true, maxlength: 20, default: "" },
    },
    documents: { type: [documentSchema], default: [] },
    documentChecklist: {
      birth_certificate: { type: Boolean, default: false },
      transfer_certificate: { type: Boolean, default: false },
      photo: { type: Boolean, default: false },
      address_proof: { type: Boolean, default: false },
    },
    siblingStudentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", default: null },
    status: { type: String, enum: ["draft", "submitted", "approved", "waitlisted", "rejected", "admitted"], default: "submitted", index: true },
    admittedStudentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", default: null },
    admittedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

applicationSchema.index({ organizationId: 1, branchId: 1, academicYearId: 1, enquiryId: 1 }, { unique: true });
applicationSchema.index(
  { organizationId: 1, branchId: 1, admittedStudentId: 1 },
  { unique: true, partialFilterExpression: { admittedStudentId: { $type: "objectId" } } },
);

module.exports = mongoose.model("AdmissionApplication", applicationSchema);
