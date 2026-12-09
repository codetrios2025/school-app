const mongoose = require("mongoose");

const staffAttendanceSettingsSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true },
    shiftStartTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, default: "09:00" },
    shiftEndTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/, default: "17:00" },
    graceMinutes: { type: Number, min: 0, max: 240, default: 10 },
    halfDayHours: { type: Number, min: 1, max: 12, default: 4 },
    selfCheckInEnabled: { type: Boolean, default: false },
    timezone: { type: String, trim: true, default: "Asia/Kolkata" },
  },
  { timestamps: true },
);

staffAttendanceSettingsSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1 },
  { unique: true, name: "unique_staff_attendance_settings" },
);

module.exports = mongoose.model("StaffAttendanceSettings", staffAttendanceSettingsSchema);
