const mongoose = require("mongoose");

const staffAttendanceSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    academicYearId: { type: mongoose.Schema.Types.ObjectId, ref: "AcademicYear", required: true, index: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    employeeType: { type: String, enum: ["teacher", "staff"], required: true },
    employeeId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    status: { type: String, enum: ["present", "absent", "half_day", "late", "on_leave"], required: true },
    checkIn: { type: Date, default: null },
    checkOut: { type: Date, default: null },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    markedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    source: { type: String, enum: ["manual", "self_check_in", "leave"], default: "manual" },
    leaveRequestId: { type: mongoose.Schema.Types.ObjectId, ref: "LeaveRequest", default: null },
  },
  { timestamps: true },
);

staffAttendanceSchema.index(
  { organizationId: 1, branchId: 1, academicYearId: 1, date: 1, employeeType: 1, employeeId: 1 },
  { unique: true, name: "unique_staff_attendance_day" },
);

module.exports = mongoose.model("StaffAttendance", staffAttendanceSchema);
