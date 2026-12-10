const mongoose = require("mongoose");

const staffSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    employeeId: { type: String, trim: true, uppercase: true, required: true, maxlength: 30 },
    name: { type: String, trim: true, required: true, maxlength: 100 },
    phone: { type: String, trim: true, maxlength: 30, default: "" },
    email: { type: String, trim: true, lowercase: true, required: true, maxlength: 254 },
    designation: { type: String, trim: true, required: true, maxlength: 80 },
    department: { type: String, trim: true, maxlength: 80, default: "" },
    joiningDate: { type: Date, required: true },
    leavingDate: { type: Date, default: null },
    photo: {
      originalName: { type: String, maxlength: 255 },
      filename: { type: String, maxlength: 100 },
      mimeType: { type: String, enum: ["image/jpeg", "image/png", "image/webp"] },
      size: { type: Number, min: 0, max: 2097152 },
    },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    loginEnabled: { type: Boolean, default: false },
    status: { type: String, enum: ["active", "inactive"], default: "active", index: true },
  },
  { timestamps: true },
);

staffSchema.index(
  { organizationId: 1, branchId: 1, employeeId: 1 },
  { unique: true, name: "unique_staff_employee_id" },
);
staffSchema.index(
  { organizationId: 1, branchId: 1, email: 1 },
  { unique: true, name: "unique_staff_email" },
);

module.exports = mongoose.model("Staff", staffSchema);
