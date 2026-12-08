const mongoose = require("mongoose");

const calendarEventSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Branch",
      default: null,
      index: true,
    },
    academicYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicYear",
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 4000, default: "" },
    type: {
      type: String,
      enum: ["holiday", "exam", "event", "meeting", "ptm", "sports", "other"],
      required: true,
    },
    startDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    endDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    allDay: { type: Boolean, default: true },
    startTime: { type: String, trim: true, default: "" },
    endTime: { type: String, trim: true, default: "" },
    audience: {
      type: String,
      enum: ["all", "teachers", "students_parents", "selected_classes"],
      default: "all",
    },
    classIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Class" }],
    staffOnly: { type: Boolean, default: false },
    staffUserIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    color: { type: String, trim: true, match: /^#[0-9a-fA-F]{6}$/, default: "#2563eb" },
    isHoliday: { type: Boolean, default: false },
    location: { type: String, trim: true, maxlength: 200, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["scheduled", "cancelled"], default: "scheduled", index: true },
  },
  { timestamps: true },
);

calendarEventSchema.index({
  organizationId: 1,
  branchId: 1,
  academicYearId: 1,
  startDate: 1,
  endDate: 1,
});

module.exports = mongoose.model("CalendarEvent", calendarEventSchema);
