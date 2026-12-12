const mongoose = require("mongoose");

const transportSettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    prorateFees: { type: Boolean, default: true },
    carryPromotedStudents: { type: Boolean, default: false },
    tripAttendanceEnabled: { type: Boolean, default: false },
    notifyParentsOnTrip: { type: Boolean, default: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

transportSettingsSchema.index({ organizationId: 1, branchId: 1 }, { unique: true, name: "unique_transport_settings_branch" });

module.exports = mongoose.model("TransportSettings", transportSettingsSchema);
