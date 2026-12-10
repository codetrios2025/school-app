const mongoose = require("mongoose");

const leaveSettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    yearBasis: { type: String, enum: ["calendar", "academic"], default: "calendar" },
    firstApprover: { type: String, enum: ["hr_manager", "branch_admin"], default: "hr_manager" },
    prorateNewJoiners: { type: Boolean, default: true },
  },
  { timestamps: true },
);

leaveSettingsSchema.index(
  { organizationId: 1, branchId: 1 },
  { unique: true, name: "unique_leave_settings" },
);

module.exports = mongoose.model("LeaveSettings", leaveSettingsSchema);
