const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");

require("../plugins/registerTenantPlugin");

const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const PeriodTemplate = require("../models/PeriodTemplate");
const Subject = require("../models/Subject");
const TimetableEntry = require("../models/TimetableEntry");
const User = require("../models/User");
const SchoolSettings = require("../models/SchoolSettings");
const { withTenantContext } = require("../plugins/tenantScope");
const timetableController = require("../controllers/timetableController");

const objectId = () => new mongoose.Types.ObjectId();

test("timetable class options are scoped by organization, branch, and selected year mapping", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  const classWithMapping = { _id: objectId(), className: "Class 1", section: "A" };
  const classWithoutMapping = { _id: objectId(), className: "Class 2", section: "B" };
  let classFilter;
  let mappingFilter;
  const originalClassFind = Class.find;
  const originalDistinct = ClassSubject.distinct;
  Class.find = (filter) => {
    classFilter = filter;
    return {
      populate() { return this; },
      sort() { return this; },
      lean: async () => [classWithMapping, classWithoutMapping],
    };
  };
  ClassSubject.distinct = async (field, filter) => {
    assert.equal(field, "classId");
    mappingFilter = filter;
    return [classWithMapping._id];
  };
  t.after(() => {
    Class.find = originalClassFind;
    ClassSubject.distinct = originalDistinct;
  });

  let body;
  await withTenantContext({ organizationId, branchId }, () => timetableController.listTimetableClasses({
    user: { organizationId, branchId },
    academicYear: { _id: academicYearId },
  }, {
    json(payload) { body = payload; return this; },
    status(code) { this.statusCode = code; return this; },
  }));

  assert.deepEqual(classFilter, { organizationId, branchId });
  assert.deepEqual(mappingFilter, { organizationId, branchId, academicYearId });
  assert.equal(body.data.length, 2);
  assert.equal(body.data[0].hasSubjects, true);
  assert.equal(body.data[1].hasSubjects, false);
});

test("a mapped class timetable entry can be saved", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  const classId = objectId();
  const templateId = objectId();
  const subjectId = objectId();
  const teacherId = objectId();
  const schoolClass = { _id: classId, className: "Class 1", section: "A" };
  const template = {
    _id: templateId,
    workingDays: ["monday"],
    periods: [{ order: 1, type: "class" }],
  };
  const subject = { _id: subjectId, name: "Mathematics" };
  const teacher = { _id: teacherId, name: "Teacher" };
  const originals = [
    [Class, "findById", Class.findById],
    [PeriodTemplate, "findOne", PeriodTemplate.findOne],
    [Subject, "findById", Subject.findById],
    [User, "findOne", User.findOne],
    [ClassSubject, "exists", ClassSubject.exists],
    [TimetableEntry, "exists", TimetableEntry.exists],
    [TimetableEntry, "create", TimetableEntry.create],
  ];
  let created;
  Class.findById = () => ({ populate: async () => schoolClass });
  PeriodTemplate.findOne = async () => template;
  Subject.findById = async () => subject;
  User.findOne = () => ({ select: async () => teacher });
  ClassSubject.exists = async () => true;
  TimetableEntry.exists = async () => false;
  TimetableEntry.create = async (entry) => {
    created = entry;
    return { _id: objectId(), ...entry };
  };
  t.after(() => originals.forEach(([model, method, implementation]) => { model[method] = implementation; }));

  let responseBody;
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(payload) { responseBody = payload; return this; },
  };
  await withTenantContext({ organizationId, branchId }, () => timetableController.createEntry({
    user: { id: String(teacherId), organizationId, branchId, roleName: "Admin" },
    academicYear: { _id: academicYearId },
    body: {
      templateId: String(templateId),
      classId: String(classId),
      day: "monday",
      periodOrder: 1,
      subjectId: String(subjectId),
      teacherId: String(teacherId),
      room: "A1",
    },
  }, response));

  assert.equal(response.statusCode, 201);
  assert.equal(responseBody.success, true);
  assert.equal(String(created.classId), String(classId));
  assert.equal(String(created.subjectId), String(subjectId));
  assert.equal(String(created.teacherId), String(teacherId));
  assert.equal(created.academicYearId, academicYearId);
});

test("administrator teacher timetable lookup uses the selected active teacher ID", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const academicYearId = objectId();
  const teacherId = objectId();
  const teacher = { _id: teacherId, name: "Assigned Teacher" };
  const originals = [
    [User, "findOne", User.findOne],
    [TimetableEntry, "find", TimetableEntry.find],
    [SchoolSettings, "findOne", SchoolSettings.findOne],
  ];
  let userFilter;
  User.findOne = (filter) => {
    userFilter = filter;
    return { select: async () => teacher };
  };
  TimetableEntry.find = () => ({
    populate() { return this; },
    sort() { return this; },
    lean: async () => [],
  });
  SchoolSettings.findOne = () => ({
    select() { return this; },
    lean: async () => ({ schoolName: "Example School" }),
  });
  t.after(() => originals.forEach(([model, method, implementation]) => {
    model[method] = implementation;
  }));

  let body;
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(payload) { body = payload; return this; },
  };
  await withTenantContext({ organizationId, branchId }, () =>
    timetableController.getTeacherTimetable({
      user: { id: String(objectId()), role: "admin", organizationId, branchId },
      query: { teacherId: String(teacherId) },
      academicYear: { _id: academicYearId },
    }, res));

  assert.equal(String(userFilter._id), String(teacherId));
  assert.equal(userFilter.role, "teacher");
  assert.equal(body.success, true);
  assert.equal(body.data.teacher.name, "Assigned Teacher");
});
