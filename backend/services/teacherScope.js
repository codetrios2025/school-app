const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const StudentEnrollment = require("../models/StudentEnrollment");

const idOf = (value) => String(value?._id || value);

const getTeacherScope = async (user, academicYearId = user?.academicYearId) => {
  const emptyScope = { classTeacherOf: [], teachingMap: [], allowedStudentIds: [] };
  if (user?.role !== "teacher" || !academicYearId || !user.organizationId) {
    return emptyScope;
  }

  const teacherId = user._id || user.id;
  const tenantScope = {
    organizationId: user.organizationId,
    branchId: user.branchId || null,
  };
  const [classTeacherOf, teachingMap] = await Promise.all([
    Class.find({
      ...tenantScope,
      classTeacherId: teacherId,
    })
      .select("className section classTeacherId")
      .lean(),
    ClassSubject.find({
      ...tenantScope,
      academicYearId,
      teacherId,
    })
      .populate("classId", "className section")
      .populate("subjectId", "name")
      .lean(),
  ]);
  const classIds = [...new Set([
    ...classTeacherOf.map((schoolClass) => idOf(schoolClass._id)),
    ...teachingMap.map((mapping) => idOf(mapping.classId)),
  ])];
  if (!classIds.length) return { ...emptyScope, classTeacherOf, teachingMap };

  const allowedStudentIds = await StudentEnrollment.distinct("studentId", {
    ...tenantScope,
    academicYearId,
    classId: { $in: classIds },
    status: { $in: ["enrolled", "repeated", "promoted"] },
  });

  return {
    classTeacherOf,
    teachingMap,
    allowedStudentIds,
  };
};

module.exports = { getTeacherScope };
