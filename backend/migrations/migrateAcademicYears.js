require("dotenv").config();
require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");
const Attendance = require("../models/Attendance");
const Fee = require("../models/Fee");
const TeacherAssignment = require("../models/TeacherAssignment");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const User = require("../models/User");
const Branch = require("../models/Branch");
const Organization = require("../models/Organization");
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

const ensureAcademicYear = async (name, currentName, organizationId) => {
  const dates = datesForYear(name);
  return AcademicYear.findOneAndUpdate(
    { organizationId, name, isCanonical: { $ne: false } },
    {
      $setOnInsert: {
        ...dates,
        status: name === currentName ? "active" : stateForYear(name),
        isCurrent: name === currentName,
        organizationId,
        branchId: null,
        schoolId: null,
        isCanonical: true,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
};

const run = async () => {
  try {
    if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required");
    await mongoose.connect(process.env.MONGO_URI);
    const legacyIndexes = new Set([
      "unique_academic_year_per_school",
      "one_current_academic_year_per_school",
    ]);
    const academicYearIndexes = await AcademicYear.collection.indexes().catch((error) => {
      if (error.codeName === "NamespaceNotFound") return [];
      throw error;
    });
    for (const index of academicYearIndexes) {
      if (legacyIndexes.has(index.name)) {
        await AcademicYear.collection.dropIndex(index.name);
      }
    }
    await seedSystemRoles();

    const [attendance, fees, assignments, branches, defaultOrganization, existingYears] = await Promise.all([
      Attendance.find({ $or: [{ academicYearId: { $exists: false } }, { academicYearId: null }] }).select("date teacherId").lean(),
      Fee.find({ $or: [{ academicYearId: { $exists: false } }, { academicYearId: null }] }).select("studentId academicYear dueDate createdAt").lean(),
      TeacherAssignment.find({ $or: [{ academicYearId: { $exists: false } }, { academicYearId: null }] }).select("teacherId createdAt").lean(),
      Branch.find({}).select("_id organizationId legacySchoolIds isMain").lean(),
      Organization.findOne({ slug: "holychild" }).select("_id").lean(),
      AcademicYear.find({}).select("_id name organizationId branchId schoolId isCurrent startDate endDate").lean(),
    ]);

    const students = await Student.find()
      .select("_id userId classId rollNumber status")
      .lean();
    const schoolIds = [
      null,
      ...(await User.distinct("schoolId", { schoolId: { $ne: null } })),
    ];
    const organizationBySchool = new Map();
    const schoolByOrganization = new Map();
    for (const branch of branches) {
      for (const branchAlias of [branch._id, ...(branch.legacySchoolIds || [])]) {
        organizationBySchool.set(String(branchAlias), branch.organizationId);
      }
      if (branch.isMain) schoolByOrganization.set(String(branch.organizationId), branch._id);
    }
    const organizationForSchool = (schoolId) => schoolId
      ? organizationBySchool.get(String(schoolId)) || null
      : defaultOrganization?._id || null;
    const unmappedSchoolIds = schoolIds.filter(
      (schoolId) => schoolId && !organizationBySchool.has(String(schoolId)),
    );
    if (unmappedSchoolIds.length) {
      throw new Error(
        `Unable to map ${unmappedSchoolIds.length} legacy school ID(s) to an organization branch. Run the SaaS tenancy migration first.`,
      );
    }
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
    const namesByOrganization = new Map();
    const addYearName = (organizationId, name) => {
      if (!organizationId || !name) return;
      const key = String(organizationId);
      if (!namesByOrganization.has(key)) namesByOrganization.set(key, new Set());
      namesByOrganization.get(key).add(name);
    };
    for (const year of existingYears) {
      const organizationId = year.organizationId ||
        organizationForSchool(year.branchId || year.schoolId);
      addYearName(organizationId, year.name);
    }
    for (const item of attendance) {
      const schoolId = schoolByUser.get(String(item.teacherId)) || null;
      addYearName(organizationForSchool(schoolId), academicYearForDate(item.date));
    }
    for (const item of fees) {
      const schoolId = studentSchool.get(String(item.studentId)) || null;
      addYearName(
        organizationForSchool(schoolId),
        normalizeAcademicYear(item.academicYear) ||
          academicYearForDate(item.dueDate || item.createdAt),
      );
    }
    for (const item of assignments) {
      const schoolId = schoolByUser.get(String(item.teacherId)) || null;
      addYearName(organizationForSchool(schoolId), academicYearForDate(item.createdAt));
    }
    const today = new Date();
    const currentNameByOrganization = new Map();
    for (const [organizationId, names] of namesByOrganization) {
      const candidates = existingYears.filter((year) => {
        const owner = String(year.organizationId ||
          organizationForSchool(year.branchId || year.schoolId) || "");
        return owner === organizationId;
      });
      const markedCurrent = candidates.filter((year) => year.isCurrent);
      const containingToday = candidates.filter(
        (year) => year.startDate <= today && year.endDate >= today,
      );
      const current = markedCurrent.find(
        (year) => year.startDate <= today && year.endDate >= today,
      ) || markedCurrent[0] || containingToday[0];
      if (current) {
        currentNameByOrganization.set(organizationId, current.name);
      } else if (names.has(academicYearForDate(today))) {
        currentNameByOrganization.set(organizationId, academicYearForDate(today));
      }
    }
    const years = new Map();
    const yearKey = (schoolId, name) => `${schoolId || "default"}:${name}`;
    for (const schoolId of schoolIds) {
      const organizationId = organizationForSchool(schoolId);
      if (!organizationId) continue;
      for (const name of namesByOrganization.get(String(organizationId)) || []) {
        years.set(
          yearKey(schoolId, name),
          await ensureAcademicYear(
            name,
            currentNameByOrganization.get(String(organizationId)),
            organizationId,
          ),
        );
      }
    }
    const yearId = (schoolId, name) => {
      const year = years.get(yearKey(schoolId, name));
      if (!year) throw new Error(`No organization academic year could be resolved for ${schoolId || "default"} / ${name}`);
      return year._id;
    };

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

    const organizationIds = [...namesByOrganization.keys()];
    for (const organizationId of organizationIds) {
      const schoolId = schoolByOrganization.get(organizationId) ||
        schoolIds.find((candidate) => String(organizationForSchool(candidate)) === organizationId);
      const currentName = currentNameByOrganization.get(organizationId);
      const currentYear = currentName ? years.get(yearKey(schoolId, currentName)) : null;
      if (!currentYear) continue;
      await AcademicYear.updateMany(
        { organizationId, isCanonical: true, isCurrent: true, _id: { $ne: currentYear._id } },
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
      const currentName = currentNameByOrganization.get(
        String(organizationForSchool(schoolId) || ""),
      );
      if (!currentName || !years.has(yearKey(schoolId, currentName))) continue;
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
    years: [...namesByOrganization.entries()].map(([organizationId, names]) => ({
      organizationId,
      names: [...names],
    })),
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
