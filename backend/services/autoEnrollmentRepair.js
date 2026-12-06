const sameId = (left, right) => String(left || "") === String(right || "");

const findPreviousEnrollment = async (models, enrollment, student, academicYear) => {
  if (!academicYear?.organizationId || !academicYear.startDate ||
      enrollment.status !== "enrolled" || student.status !== "active" ||
      !sameId(enrollment.classId, student.classId)) {
    return false;
  }
  const previousYear = await models.AcademicYear.findOne({
    organizationId: academicYear.organizationId,
    endDate: { $lt: academicYear.startDate },
  })
    .sort({ endDate: -1 })
    .lean();
  if (!previousYear) return false;
  const previousEnrollment = await models.StudentEnrollment.findOne({
    studentId: student._id,
    academicYearId: previousYear._id,
    classId: enrollment.classId,
    status: "enrolled",
  }).lean();
  return Boolean(previousEnrollment);
};

const hasLinkedData = async (models, enrollment) => {
  const { studentId, academicYearId } = enrollment;
  const [promotion, attendance, fee, mark, result] = await Promise.all([
    models.PromotionHistory.exists({
      studentId,
      $or: [{ fromYearId: academicYearId }, { toYearId: academicYearId }],
    }),
    models.Attendance.exists({ academicYearId, "records.studentId": studentId }),
    models.Fee.exists({ academicYearId, studentId }),
    models.Mark.exists({ academicYearId, studentId }),
    models.ExamResult.exists({ academicYearId, studentId }),
  ]);
  return Boolean(promotion || attendance || fee || mark || result);
};

const getRepairCandidate = async (models, enrollment) => {
  const [student, academicYear] = await Promise.all([
    models.Student.findById(enrollment.studentId).populate("userId", "name").lean(),
    models.AcademicYear.findById(enrollment.academicYearId).lean(),
  ]);
  if (!student || !academicYear || await hasLinkedData(models, enrollment)) return null;
  const taggedBackfill = enrollment.origin === "migration_backfill";
  if (!taggedBackfill && !await findPreviousEnrollment(models, enrollment, student, academicYear)) {
    return null;
  }
  return {
    enrollment,
    studentName: student.userId?.name || "Student",
    academicYearName: academicYear.name,
    reason: taggedBackfill
      ? "Created by the academic-year migration backfill; no promotion history or year-linked data exists."
      : "Legacy backfill signature: same active class enrollment in the immediately preceding year, with no promotion history or year-linked data.",
  };
};

const findRepairableEnrollments = async (models) => {
  const enrollments = await models.StudentEnrollment.find({
    $or: [
      { origin: "migration_backfill" },
      { origin: { $exists: false } },
    ],
  }).lean();
  const candidates = [];
  for (const enrollment of enrollments) {
    const candidate = await getRepairCandidate(models, enrollment);
    if (candidate) candidates.push(candidate);
  }
  return candidates;
};

const runAutoEnrollmentRepair = async ({ models, apply = false, log = console.log }) => {
  const candidates = await findRepairableEnrollments(models);
  let deletedCount = 0;
  log(apply ? "APPLY MODE: eligible enrollments will be removed." : "DRY RUN: no enrollments will be removed.");
  for (const candidate of candidates) {
    const { enrollment, studentName, academicYearName, reason } = candidate;
    log(`${studentName} · ${academicYearName} · ${enrollment._id}: ${reason}`);
    if (apply) {
      const currentEnrollment = await models.StudentEnrollment.findById(enrollment._id).lean();
      if (!currentEnrollment || !await getRepairCandidate(models, currentEnrollment)) {
        log(`Skipped ${studentName} · ${academicYearName} · ${enrollment._id}: it is no longer eligible.`);
        continue;
      }
      const result = await models.StudentEnrollment.deleteOne({ _id: enrollment._id });
      deletedCount += result.deletedCount || 0;
      if (!result.deletedCount) {
        log(`Skipped ${studentName} · ${academicYearName} · ${enrollment._id}: it was already removed.`);
      }
    }
  }
  if (!candidates.length) log("No safely identifiable auto-created enrollments found.");
  log(apply
    ? `Removed ${deletedCount} enrollment(s).`
    : `Would remove ${candidates.length} enrollment(s) if applied. Review this list, then rerun with --apply to delete eligible records.`);
  return { candidates, deletedCount };
};

module.exports = { findRepairableEnrollments, runAutoEnrollmentRepair };
