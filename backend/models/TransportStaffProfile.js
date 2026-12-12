const mongoose = require("mongoose");

const transportStaffProfileSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    staffId: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", required: true, index: true },
    duty: { type: String, enum: ["driver", "conductor"], required: true },
    licenceNumber: { type: String, trim: true, maxlength: 40, default: "", select: false },
    licenceExpiry: { type: Date, default: null },
    badgeNumber: { type: String, trim: true, maxlength: 40, default: "" },
    phone: { type: String, trim: true, maxlength: 20, default: "" },
    emergencyContactName: { type: String, trim: true, maxlength: 100, default: "" },
    emergencyContact: { type: String, trim: true, maxlength: 20, default: "" },
  },
  { timestamps: true },
);

transportStaffProfileSchema.index(
  { organizationId: 1, branchId: 1, staffId: 1, duty: 1 },
  { unique: true, name: "unique_transport_duty_profile" },
);

module.exports = mongoose.model("TransportStaffProfile", transportStaffProfileSchema);
