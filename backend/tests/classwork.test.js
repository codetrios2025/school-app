const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");

require("../plugins/registerTenantPlugin");

const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const AssignmentSubmission = require("../models/AssignmentSubmission");
const PortalAssignment = require("../models/PortalAssignment");
const StudentEnrollment = require("../models/StudentEnrollment");
const Subject = require("../models/Subject");
const UserNotification = require("../models/UserNotification");
const { getManagedAssignments, createAssignment, updateAssignment, deleteAssignment } =
  require("../controllers/portalController");

const objectId = () => new mongoose.Types.ObjectId();

const response = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.body = payload; return this; },
});

const restore = (t, originals) => t.after(() => originals.forEach(
  ([model, method, implementation]) => { model[method] = implementation; },
));

const populatedQuery = (assignment) => ({
  populate() { return this; },
  lean: async () => assignment,
});

const scopeQuery = (result) => ({
  select() { return this; },
  populate() { return this; },
  lean: async () => result,
});

test("classwork creation requires an active-year class-subject mapping", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  const teacherId = objectId();
  const classId = objectId();
  const subjectId = objectId();
  const assignmentId = objectId();
  const mappedTeacherId = objectId();
  const schoolClass = { _id: classId, section: "A" };
  const originals = [
    [Class, "find", Class.find],
    [Class, "findById", Class.findById],
    [ClassSubject, "find", ClassSubject.find],
    [ClassSubject, "findOne", ClassSubject.findOne],
    [StudentEnrollment, "distinct", StudentEnrollment.distinct],
    [StudentEnrollment, "exists", StudentEnrollment.exists],
    [StudentEnrollment, "find", StudentEnrollment.find],
    [Subject, "findById", Subject.findById],
    [PortalAssignment, "create", PortalAssignment.create],
    [PortalAssignment, "findById", PortalAssignment.findById],
    [UserNotification, "insertMany", UserNotification.insertMany],
  ];
  let mappingFilter;
  let created;
  Class.find = () => scopeQuery([]);
  Class.findById = async () => schoolClass;
  ClassSubject.find = () => scopeQuery([{
    _id: objectId(),
    classId,
    sectionId: "A",
    subjectId,
    teacherId: mappedTeacherId,
  }]);
  ClassSubject.findOne = async (filter) => {
    mappingFilter = filter;
    return { _id: objectId(), teacherId: mappedTeacherId };
  };
  StudentEnrollment.distinct = async () => [];
  StudentEnrollment.find = () => scopeQuery([]);
  StudentEnrollment.exists = async (filter) => {
    assert.equal(String(filter.classId), String(classId));
    assert.equal(String(filter.academicYearId), String(academicYearId));
    return true;
  };
  Subject.findById = async () => ({ _id: subjectId });
  PortalAssignment.create = async (data) => {
    created = data;
    return { _id: assignmentId };
  };
  PortalAssignment.findById = () => populatedQuery({
    _id: assignmentId,
    title: "Fractions",
    classId: schoolClass,
  });
  UserNotification.insertMany = async (documents) =>
    documents.map((document) => ({ _id: objectId(), isRead: false, ...document }));
  restore(t, originals);

  const res = response();
  await createAssignment({
    user: { id: teacherId, role: "teacher", organizationId, branchId },
    academicYear: { _id: academicYearId },
    body: {
      classId: String(classId),
      subjectId: String(subjectId),
      title: "Fractions",
      dueDate: "2026-10-10",
    },
    app: { get: () => null },
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(String(mappingFilter.teacherId), String(teacherId));
  assert.equal(String(mappingFilter.organizationId), String(organizationId));
  assert.equal(String(mappingFilter.academicYearId), String(academicYearId));
  assert.equal(String(created.classId), String(classId));
  assert.equal(String(created.teacherId), String(mappedTeacherId));
  assert.equal(String(created.createdBy), String(teacherId));
});

test("teacher classwork list is restricted to their mapped classes", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  const teacherId = objectId();
  const classId = objectId();
  const originals = [
    [Class, "find", Class.find],
    [ClassSubject, "find", ClassSubject.find],
    [StudentEnrollment, "distinct", StudentEnrollment.distinct],
    [PortalAssignment, "find", PortalAssignment.find],
    [AssignmentSubmission, "aggregate", AssignmentSubmission.aggregate],
    [StudentEnrollment, "aggregate", StudentEnrollment.aggregate],
  ];
  let listFilter;
  Class.find = () => scopeQuery([]);
  ClassSubject.find = (filter) => {
    assert.equal(String(filter.teacherId), String(teacherId));
    return scopeQuery([{
      classId,
      sectionId: "A",
      subjectId: objectId(),
      teacherId,
    }]);
  };
  StudentEnrollment.distinct = async () => [];
  AssignmentSubmission.aggregate = async () => [];
  StudentEnrollment.aggregate = async () => [];
  PortalAssignment.find = (filter) => {
    listFilter = filter;
    return {
      populate() { return this; },
      sort() { return this; },
      lean: async () => [{
          _id: objectId(),
          title: "Reading",
          classId: { _id: classId, className: "Class 1", section: "A" },
          subjectId: { name: "English" },
          dueDate: new Date(Date.now() + 86400000),
        }],
    };
  };
  restore(t, originals);

  const res = response();
  await getManagedAssignments({
    user: { id: teacherId, role: "teacher", organizationId, branchId },
    academicYear: { _id: academicYearId },
    query: {},
  }, res);

  assert.equal(String(listFilter.classId.$in[0]), String(classId));
  assert.equal(String(listFilter.academicYearId), String(academicYearId));
  assert.equal(res.body.data[0].submittedCount, 0);
});

test("classwork can be edited and deleted in the active tenant and year", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  const adminId = objectId();
  const classId = objectId();
  const subjectId = objectId();
  const assignmentId = objectId();
  const schoolClass = { _id: classId, section: "A" };
  const assignment = {
    _id: assignmentId,
    attachment: undefined,
    async save() {},
    async deleteOne() { this.deleted = true; },
  };
  const originals = [
    [PortalAssignment, "findOne", PortalAssignment.findOne],
    [PortalAssignment, "findById", PortalAssignment.findById],
    [Class, "findById", Class.findById],
    [ClassSubject, "findOne", ClassSubject.findOne],
    [StudentEnrollment, "exists", StudentEnrollment.exists],
    [AssignmentSubmission, "find", AssignmentSubmission.find],
    [AssignmentSubmission, "deleteMany", AssignmentSubmission.deleteMany],
  ];
  let findFilter;
  PortalAssignment.findOne = (filter) => {
    findFilter = filter;
    return Promise.resolve(assignment);
  };
  PortalAssignment.findById = () => populatedQuery({
    _id: assignmentId,
    title: "Updated work",
    subjectId: { name: "Math" },
  });
  Class.findById = async () => schoolClass;
  ClassSubject.findOne = async () => ({ _id: objectId() });
  StudentEnrollment.exists = async () => true;
  AssignmentSubmission.find = () => ({
    select() { return this; },
    lean: async () => [],
  });
  AssignmentSubmission.deleteMany = async () => ({ deletedCount: 0 });
  restore(t, originals);

  const req = {
    params: { id: String(assignmentId) },
    user: { id: adminId, role: "admin", organizationId, branchId },
    academicYear: { _id: academicYearId },
    body: {
      classId: String(classId),
      subjectId: String(subjectId),
      title: "Updated work",
      description: "Instructions",
      dueDate: "2026-11-12",
    },
  };
  const updateResponse = response();
  await updateAssignment(req, updateResponse);
  assert.equal(updateResponse.statusCode, null);
  assert.equal(String(assignment.classId), String(classId));
  assert.equal(assignment.title, "Updated work");

  const deleteResponse = response();
  await deleteAssignment({ ...req, body: undefined }, deleteResponse);
  assert.equal(deleteResponse.statusCode, null);
  assert.equal(assignment.deleted, true);
  assert.equal(String(findFilter.academicYearId), String(academicYearId));
});
