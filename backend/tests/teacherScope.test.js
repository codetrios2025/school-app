const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");

require("../plugins/registerTenantPlugin");

const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const StudentEnrollment = require("../models/StudentEnrollment");
const { getTeacherScope } = require("../services/teacherScope");

const objectId = () => new mongoose.Types.ObjectId();

test("teacher scope uses class-teacher and mapped-subject assignments for the active tenant, branch, and year", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  const teacherId = objectId();
  const classTeacherClassId = objectId();
  const subjectClassId = objectId();
  const studentIds = [objectId(), objectId(), objectId()];
  const originals = [
    [Class, "find", Class.find],
    [ClassSubject, "find", ClassSubject.find],
    [StudentEnrollment, "distinct", StudentEnrollment.distinct],
  ];
  let classFilter;
  let mappingFilter;
  let enrollmentFilter;

  Class.find = (filter) => {
    classFilter = filter;
    return {
      select() { return this; },
      lean: async () => [{ _id: classTeacherClassId, className: "6", section: "A", classTeacherId: teacherId }],
    };
  };
  ClassSubject.find = (filter) => {
    mappingFilter = filter;
    return {
      populate() { return this; },
      lean: async () => [{
        _id: objectId(),
        classId: { _id: subjectClassId, className: "7", section: "B" },
        sectionId: "B",
        subjectId: { _id: objectId(), name: "Science" },
        teacherId,
      }],
    };
  };
  StudentEnrollment.distinct = async (field, filter) => {
    assert.equal(field, "studentId");
    enrollmentFilter = filter;
    return studentIds;
  };
  t.after(() => originals.forEach(([model, method, implementation]) => {
    model[method] = implementation;
  }));

  const scope = await getTeacherScope({
    id: teacherId,
    role: "teacher",
    organizationId,
    branchId,
  }, academicYearId);

  for (const filter of [classFilter, mappingFilter, enrollmentFilter]) {
    assert.equal(String(filter.organizationId), String(organizationId));
    assert.equal(String(filter.branchId), String(branchId));
  }
  assert.equal(String(mappingFilter.academicYearId), String(academicYearId));
  assert.equal(String(enrollmentFilter.academicYearId), String(academicYearId));
  assert.equal(String(classFilter.classTeacherId), String(teacherId));
  assert.equal(String(mappingFilter.teacherId), String(teacherId));
  assert.deepEqual(
    enrollmentFilter.classId.$in.map(String).sort(),
    [classTeacherClassId, subjectClassId].map(String).sort(),
  );
  assert.equal(scope.classTeacherOf.length, 1);
  assert.equal(scope.teachingMap.length, 1);
  assert.deepEqual(scope.allowedStudentIds.map(String), studentIds.map(String));
});
