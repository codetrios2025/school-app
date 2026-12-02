require("dotenv").config();
const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");
const Attendance = require("../models/Attendance");
const Fee = require("../models/Fee");
const TeacherAssignment = require("../models/TeacherAssignment");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const PromotionHistory = require("../models/PromotionHistory");
const { seedSystemRoles } = require("../seeds/roleSeed");

const academicYearForDate = (dateValue) => {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "2026-27";
  const startYear = date.getUTCMonth() >= 3 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
  return `${startYear}-${String(startYear + 1).slice(-2)}`;
};

const normalizeAcademicYear = (value) => {
  const match = String(value || "").match(/^(\d{4})\s*[-/]\s*(\d{2}|\d{4})$/);
  if (!match) return null;
  return `${match[1]}-${match[2].slice(-2)}`;
};

const datesForYear = (name) => {
  const startYear = Number(name.slice(0, 4));
  return {
    startDate: new Date(Date.UTC(startYear, 3, 1)),
    endDate: new Date(Date.UTC(startYear + 1, 2, 31, 23, 59, 59, 999)),
  };
};

const stateForYear = (name, now = new Date()) => {
  const { startDate, endDate } = datesForYear(name);
  if (now < startDate) return "upcoming";
  if (now > endDate) return "closed";
  return "active";
};

const ensureAcademicYear = async (name, currentName, schoolId) => {
  const dates = datesForYear(name);
  return AcademicYear.findOneAndUpdate(
    { schoolId: schoolId || null, name },
    {
      $setOnInsert: {
        ...dates,
        status: name === currentName ? "active" : stateForYear(name),
        isCurrent: name === currentName,
        schoolId: schoolId || null,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
};

const run = async () => {
  try {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
    await mongoose.connect(process.env.MONGO_URI);
    await seedSystemRoles();

    const currentName = academicYearForDate(new Date());
    const names = new Set([currentName, "2026-27"]);
    const [attendance, fees, assignments] = await Promise.all([
      Attendance.find({ $or: [{ academicYearId: { $exists: false } }, { academicYearId: null }] }).select("date teacherId").lean(),
      Fee.find({ $or: [{ academicYearId: { $exists: false } }, { academicYearId: null }] }).select("studentId academicYear dueDate createdAt").lean(),
      TeacherAssignment.find({ $or: [{ academicYearId: { $exists: false } }, { academicYearId: null }] }).select("teacherId createdAt").lean(),
    ]);
    attendance.forEach((item) => names.add(academicYearForDate(item.date)));
    fees.forEach((item) => names.add(
      normalizeAcademicYear(item.academicYear) ||
      academicYearForDate(item.dueDate || item.createdAt),
    ));
    assignments.forEach((item) => names.add(academicYearForDate(item.createdAt)));

    const students = await Student.find()
      .select("_id userId classId rollNumber status")
      .lean();
    const schoolIds = [
      null,
      ...(await User.distinct("schoolId", { schoolId: { $ne: null } })),
    ];
    const relevantUserIds = [
      ...students.map((student) => student.userId),
      ...attendance.map((item) => item.teacherId),
      ...assignments.map((item) => item.teacherId),
    ].filter(Boolean);
    const users = await User.find({ _id: { $in: relevantUserIds } })
      .select("_id schoolId")
      .lean();
    const schoolByUser = new Map(users.map((user) => [
      String(user._id),
      user.schoolId ? String(user.schoolId) : null,
    ]));
    const studentSchool = new Map(students.map((student) => [
      String(student._id),
      schoolByUser.get(String(student.userId)) || null,
    ]));
    const years = new Map();
    const yearKey = (schoolId, name) => `${schoolId || "default"}:${name}`;
    for (const schoolId of schoolIds) {
      for (const name of names) {
        years.set(
          yearKey(schoolId, name),
          await ensureAcademicYear(name, currentName, schoolId),
        );
      }
    }
    const yearId = (schoolId, name) => years.get(yearKey(schoolId, name))._id;

    for (const item of attendance) {
      const schoolId = schoolByUser.get(String(item.teacherId)) || null;
      await Attendance.updateOne(
        { _id: item._id, $or: [{ academicYearId: { $exists: false } }, { academicYearId: null }] },
        { $set: { academicYearId: yearId(schoolId, academicYearForDate(item.date)) } },
      );
    }
    for (const item of fees) {
      const name = normalizeAcademicYear(item.academicYear) ||
        academicYearForDate(item.dueDate || item.createdAt);
      const schoolId = studentSchool.get(String(item.studentId)) || null;
      await Fee.updateOne(
        { _id: item._id, $or: [{ academicYearId: { $exists: false } }, { academicYearId: null }] },
        { $set: { academicYearId: yearId(schoolId, name) } },
      );
    }
    for (const item of assignments) {
      const schoolId = schoolByUser.get(String(item.teacherId)) || null;
      await TeacherAssignment.updateOne(
        { _id: item._id, $or: [{ academicYearId: { $exists: false } }, { academicYearId: null }] },
        { $set: { academicYearId: yearId(schoolId, academicYearForDate(item.createdAt)) } },
      );
    }

    const [allAttendance, allFees] = await Promise.all([
      Attendance.find().select("_id teacherId schoolId").lean(),
      Fee.find().select("_id studentId schoolId").lean(),
    ]);
    const feeStudentIds = [...new Set(allFees.map((item) => String(item.studentId)))];
    const feeStudents = await Student.find({ _id: { $in: feeStudentIds } })
      .select("_id userId")
      .lean();
    const tenantUserIds = [
      ...allAttendance.map((item) => item.teacherId),
      ...feeStudents.map((item) => item.userId),
    ].filter(Boolean);
    const tenantUsers = await User.find({ _id: { $in: tenantUserIds } })
      .select("_id schoolId")
      .lean();
    const tenantByUser = new Map(tenantUsers.map((user) => [
      String(user._id),
      user.schoolId || null,
    ]));
    const tenantByStudent = new Map(feeStudents.map((student) => [
      String(student._id),
      tenantByUser.get(String(student.userId)) || null,
    ]));
    for (const item of allAttendance) {
      if (item.schoolId) continue;
      await Attendance.updateOne(
        { _id: item._id, $or: [{ schoolId: { $exists: false } }, { schoolId: null }] },
        { $set: { schoolId: tenantByUser.get(String(item.teacherId)) || null } },
      );
    }
    for (const item of allFees) {
      if (item.schoolId) continue;
      await Fee.updateOne(
        { _id: item._id, $or: [{ schoolId: { $exists: false } }, { schoolId: null }] },
        { $set: { schoolId: tenantByStudent.get(String(item.studentId)) || null } },
      );
    }

    for (const schoolId of schoolIds) {
      const currentYear = years.get(yearKey(schoolId, currentName));
      await AcademicYear.updateMany(
        { schoolId: schoolId || null, isCurrent: true, _id: { $ne: currentYear._id } },
        { $set: { isCurrent: false } },
      );
      await AcademicYear.updateOne(
        { _id: currentYear._id },
        { $set: { isCurrent: true, status: "active" } },
      );
    }
    let enrollmentsCreated = 0;
    for (const student of students) {
      const schoolId = studentSchool.get(String(student._id)) || null;
      const result = await StudentEnrollment.updateOne(
        { studentId: student._id, academicYearId: yearId(schoolId, currentName) },
        {
          $setOnInsert: {
            studentId: student._id,
            classId: student.classId,
            rollNumber: student.rollNumber,
            academicYearId: yearId(schoolId, currentName),
            status: student.status === "inactive" ? "left" : "enrolled",
            schoolId,
          },
        },
        { upsert: true },
      );
      enrollmentsCreated += result.upsertedCount || 0;
    }

    const indexes = await TeacherAssignment.collection.indexes();
    if (indexes.some((index) => index.name === "teacherId_1_classId_1_subjectId_1")) {
      await TeacherAssignment.collection.dropIndex("teacherId_1_classId_1_subjectId_1");
    }
    await Promise.all([
      AcademicYear.createIndexes(),
      StudentEnrollment.createIndexes(),
      PromotionHistory.createIndexes(),
      Attendance.createIndexes(),
      Fee.createIndexes(),
      TeacherAssignment.createIndexes(),
    ]);

    console.log("Academic year migration complete.", {
      years: [...names],
      attendanceLinked: attendance.length,
      feesLinked: fees.length,
      assignmentsLinked: assignments.length,
      attendanceSchoolIdsBackfilled: allAttendance.filter((item) => !item.schoolId).length,
      feeSchoolIdsBackfilled: allFees.filter((item) => !item.schoolId).length,
      enrollmentsCreated,
    });
  } catch (error) {
    console.error("Academic year migration failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
