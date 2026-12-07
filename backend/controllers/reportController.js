const mongoose = require("mongoose");
const Attendance = require("../models/Attendance");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const { getDaysOff } = require("../services/calendarEvents");

// 📊 Class Report (date range)
exports.getClassReport = async (req, res) => {
  try {
    const { classId, fromDate, toDate } = req.query;

    const data = await Attendance.find({
      classId,
      date: { $gte: fromDate, $lte: toDate },
      academicYearId: req.academicYear?._id,
    }).populate("records.studentId", "name");

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// 📊 Student Monthly Report
exports.getStudentReport = async (req, res) => {
  try {
    const { studentId, month } = req.query;
    if (!mongoose.Types.ObjectId.isValid(studentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid student ID",
      });
    }

    const isStaff = ["admin", "teacher"].includes(req.user.role);
    if (!isStaff) {
      if (!["student", "parent"].includes(req.user.role)) {
        return res.status(403).json({
          success: false,
          message: "You cannot view student attendance reports",
        });
      }

      const studentFilter = { _id: studentId };
      if (req.user.role === "student") {
        studentFilter.userId = req.user.id;
      } else {
        const parent = await User.findById(req.user.id).select("email");
        if (!parent?.email) {
          return res.status(403).json({
            success: false,
            message: "You cannot view student attendance reports",
          });
        }
        studentFilter.parentEmail = new RegExp(
          `^${parent.email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          "i",
        );
      }

      const ownedStudent = await Student.exists(studentFilter);
      if (!ownedStudent) {
        return res.status(403).json({
          success: false,
          message: "You cannot view this student's attendance report",
        });
      }
    }

    const start = `${month}-01`;
    const end = `${month}-31`;

    const records = await Attendance.find({
      date: { $gte: start, $lte: end },
      "records.studentId": studentId,
      academicYearId: req.academicYear?._id,
    });
    const enrollment = await StudentEnrollment.findOne({
      studentId,
      academicYearId: req.academicYear?._id,
      status: { $in: ["enrolled", "repeated", "promoted"] },
    }).select("classId").lean();
    const daysOff = await getDaysOff({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      academicYearId: req.academicYear?._id,
      classId: enrollment?.classId,
      fromDate: start,
      toDate: end,
      includeEvents: req.user.moduleAvailability?.events === true,
    });

    let present = 0;
    let total = 0;

    records.forEach((att) => {
      if (daysOff.has(att.date)) return;
      att.records.forEach((r) => {
        if (r.studentId.toString() === studentId) {
          total++;
          if (r.status === "present") present++;
        }
      });
    });

    const percentage = total ? ((present / total) * 100).toFixed(2) : 0;

    res.json({
      success: true,
      present,
      total,
      percentage,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
