const mongoose = require("mongoose");

const attendanceSchema = new mongoose.Schema(
  {
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      required: true,
    },
    academicYearId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AcademicYear",
      index: true,
    },
    schoolId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },

    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
    },

    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    holidayOverrideReason: { type: String, trim: true, maxlength: 500, default: "" },
    holidayOverrideBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },

    date: {
      type: String, // YYYY-MM-DD
      required: true,
    },

    records: [
      {
        studentId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Student",
        },
        status: {
          type: String,
          enum: ["present", "absent"],
          default: "present",
        },
      },
    ],
  },
  { timestamps: true },
);

attendanceSchema.index(
  { classId: 1, subjectId: 1, date: 1, academicYearId: 1 },
  { unique: true },
);
attendanceSchema.index({ "records.studentId": 1, date: -1 });

module.exports = mongoose.model("Attendance", attendanceSchema);
