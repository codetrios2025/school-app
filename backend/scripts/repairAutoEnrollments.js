require("dotenv").config();
require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");
const Attendance = require("../models/Attendance");
const ExamResult = require("../models/ExamResult");
const Fee = require("../models/Fee");
const Mark = require("../models/Mark");
const PromotionHistory = require("../models/PromotionHistory");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const { runAutoEnrollmentRepair } = require("../services/autoEnrollmentRepair");

const main = async () => {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
  await mongoose.connect(process.env.MONGO_URI);
  await runAutoEnrollmentRepair({
    models: {
      AcademicYear,
      Attendance,
      ExamResult,
      Fee,
      Mark,
      PromotionHistory,
      Student,
      StudentEnrollment,
    },
    apply: process.argv.includes("--apply"),
  });
};

main()
  .catch((error) => {
    console.error("Enrollment repair failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
