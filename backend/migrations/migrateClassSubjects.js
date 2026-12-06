require("dotenv").config();
require("../plugins/registerTenantPlugin");
const mongoose = require("mongoose");
const AcademicYear = require("../models/AcademicYear");
const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const TeacherAssignment = require("../models/TeacherAssignment");
const Subject = require("../models/Subject");
const User = require("../models/User");

const isObjectId = (value) => value && mongoose.Types.ObjectId.isValid(value);

const run = async () => {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is required to migrate class subjects.");
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const assignments = await TeacherAssignment.collection.find({
      classId: { $type: "objectId" },
      subjectId: { $type: "objectId" },
      teacherId: { $type: "objectId" },
      academicYearId: { $type: "objectId" },
    }).sort({ createdAt: 1, _id: 1 }).toArray();
    const classIds = [...new Set(assignments.map((item) => String(item.classId)))];
    const classes = await Class.collection.find({
      _id: { $in: classIds.map((id) => new mongoose.Types.ObjectId(id)) },
    }).toArray();
    const classById = new Map(classes.map((item) => [String(item._id), item]));
    const userIds = [...new Set(assignments.map((item) => String(item.teacherId)))];
    const users = await User.collection.find({
      _id: { $in: userIds.map((id) => new mongoose.Types.ObjectId(id)) },
    }).project({ _id: 1, organizationId: 1, branchId: 1, schoolId: 1 }).toArray();
    const userById = new Map(users.map((item) => [String(item._id), item]));
    const subjectIds = [...new Set(assignments.map((item) => String(item.subjectId)))];
    const subjects = await Subject.collection.find({
      _id: { $in: subjectIds.map((id) => new mongoose.Types.ObjectId(id)) },
    }).project({ _id: 1, organizationId: 1, branchId: 1, schoolId: 1 }).toArray();
    const subjectById = new Map(subjects.map((item) => [String(item._id), item]));
    const academicYearIds = [...new Set(assignments.map((item) => String(item.academicYearId)))];
    const academicYears = await AcademicYear.collection.find({
      _id: { $in: academicYearIds.map((id) => new mongoose.Types.ObjectId(id)) },
    }).project({ _id: 1, organizationId: 1 }).toArray();
    const academicYearById = new Map(academicYears.map((item) => [String(item._id), item]));
    let created = 0;
    let skipped = 0;

    for (const assignment of assignments) {
      const schoolClass = classById.get(String(assignment.classId));
      const teacher = userById.get(String(assignment.teacherId));
      const subject = subjectById.get(String(assignment.subjectId));
      const academicYear = academicYearById.get(String(assignment.academicYearId));
      const organizationId = schoolClass?.organizationId || assignment.organizationId;
      const branchId = schoolClass?.branchId || schoolClass?.schoolId ||
        assignment.branchId || assignment.schoolId;
      if (!schoolClass?.section || !isObjectId(organizationId) || !isObjectId(branchId) ||
          !teacher || !subject || !academicYear ||
          (assignment.organizationId && String(assignment.organizationId) !== String(organizationId)) ||
          (assignment.branchId && String(assignment.branchId) !== String(branchId)) ||
          (teacher.organizationId && String(teacher.organizationId) !== String(organizationId)) ||
          ((teacher.branchId || teacher.schoolId) && String(teacher.branchId || teacher.schoolId) !== String(branchId)) ||
          (subject.organizationId && String(subject.organizationId) !== String(organizationId)) ||
          ((subject.branchId || subject.schoolId) && String(subject.branchId || subject.schoolId) !== String(branchId)) ||
          (academicYear.organizationId && String(academicYear.organizationId) !== String(organizationId))) {
        skipped += 1;
        continue;
      }

      const filter = {
        organizationId,
        branchId,
        academicYearId: assignment.academicYearId,
        classId: assignment.classId,
        sectionId: schoolClass.section,
        subjectId: assignment.subjectId,
      };
      const result = await ClassSubject.collection.updateOne(filter, {
        $setOnInsert: {
          ...filter,
          schoolId: branchId,
          teacherId: assignment.teacherId,
          createdAt: assignment.createdAt || new Date(),
          updatedAt: new Date(),
        },
      }, { upsert: true });
      created += result.upsertedCount || 0;
      const matchingTeacher = teacher.organizationId
        ? String(teacher.organizationId) === String(organizationId)
        : String(teacher.branchId || teacher.schoolId || "") === String(branchId);
      if (!matchingTeacher) continue;
      await User.collection.updateOne(
        {
          _id: assignment.teacherId,
          ...(teacher.organizationId
            ? { organizationId }
            : { $or: [{ branchId }, { schoolId: branchId }] }),
        },
        { $addToSet: { "teacherProfile.subjectIds": assignment.subjectId } },
      );
    }

    await ClassSubject.createIndexes();
    console.log("Class subject migration complete.", { sourceAssignments: assignments.length, created, skipped });
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error) => {
  console.error("Class subject migration failed:", error.message);
  process.exitCode = 1;
});
