const mongoose = require("mongoose");

const attendanceSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: "attendance",
    },
    mobileNotificationsEnabled: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

attendanceSettingsSchema.index(
  { organizationId: 1, branchId: 1, key: 1 },
  { unique: true },
);

module.exports = mongoose.model("AttendanceSettings", attendanceSettingsSchema);
