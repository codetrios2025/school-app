const mongoose = require("mongoose");

const staffAttendanceMonthLockSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true },
    month: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    lockedAt: { type: Date, default: Date.now },
    lockedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: true },
);

staffAttendanceMonthLockSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, month: 1 },
  { unique: true, name: "unique_staff_attendance_month_lock" },
);

module.exports = mongoose.model("StaffAttendanceMonthLock", staffAttendanceMonthLockSchema);
