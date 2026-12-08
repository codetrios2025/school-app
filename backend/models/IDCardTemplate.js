const mongoose = require("mongoose");

const cardFields = [
  "name",
  "photo",
  "signature",
  "seal",
  "cardNumber",
  "admissionNo",
  "rollNumber",
  "className",
  "section",
  "dateOfBirth",
  "bloodGroup",
  "guardianName",
  "contactNumber",
  "employeeId",
  "designation",
  "department",
  "joiningDate",
  "schoolName",
  "branchName",
  "schoolAddress",
  "schoolPhone",
  "principalName",
  "returnInstructions",
  "academicYear",
  "issueDate",
  "validUntil",
];

const idCardTemplateSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    memberType: { type: String, enum: ["student", "staff"], required: true },
    visibleFields: {
      type: Map,
      of: Boolean,
      default: () => ({}),
    },
    frontFields: {
      type: [{ type: String, enum: cardFields }],
      default: () => ["photo", "name", "cardNumber", "className", "rollNumber"],
    },
    backFields: {
      type: [{ type: String, enum: cardFields }],
      default: () => ["schoolName", "branchName", "schoolAddress", "schoolPhone", "academicYear", "contactNumber", "bloodGroup", "guardianName", "principalName", "signature", "seal", "returnInstructions", "issueDate", "validUntil"],
    },
    dimensions: {
      widthMm: { type: Number, default: 85.6, min: 85.6, max: 85.6 },
      heightMm: { type: Number, default: 53.98, min: 53.98, max: 53.98 },
    },
    isDefault: { type: Boolean, default: false },
    replacementFeeAmount: { type: Number, default: 0, min: 0, max: 10000000 },
  },
  { timestamps: true },
);

idCardTemplateSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, name: 1 },
  { unique: true },
);

module.exports = mongoose.model("IDCardTemplate", idCardTemplateSchema);
