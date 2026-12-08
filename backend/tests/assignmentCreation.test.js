const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");

require("../plugins/registerTenantPlugin");

const Assignment = require("../models/TeacherAssignment");
const Class = require("../models/Class");
const Subject = require("../models/Subject");
const User = require("../models/User");
const emailAdapter = require("../utils/sendEmail");
const { withTenantContext } = require("../plugins/tenantScope");
const originalEmailAdapter = emailAdapter.sendEmail;
emailAdapter.sendEmail = async () => ({ accepted: ["teacher@example.test"] });
const createAssignment = require("../controllers/teacherAssignmentController").createAssignment;
emailAdapter.sendEmail = originalEmailAdapter;

const objectId = () => new mongoose.Types.ObjectId();

test("assignment creation runs insertMany with tenant scope under Mongoose 9", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const teacherId = objectId();
  const classId = objectId();
  const subjectId = objectId();
  const academicYearId = objectId();
  const ids = [
    [User, "findOne", async () => ({ _id: teacherId, name: "Teacher", email: "teacher@example.test" })],
    [Class, "find", async () => [{ _id: classId, className: "Class 1", section: "A" }]],
    [Subject, "find", async () => [{ _id: subjectId, name: "Mathematics" }]],
    [Assignment, "countDocuments", async () => 0],
  ];
  const originals = ids.map(([model, method]) => [model, method, model[method]]);
  const originalCollectionInsertMany = Assignment.collection.insertMany;
  const originalFind = Assignment.find;
  let inserted;
  let controllerResponse;

  ids.forEach(([model, method, implementation]) => { model[method] = implementation; });
  Assignment.collection.insertMany = async (documents) => {
    inserted = documents;
    return { acknowledged: true, insertedCount: documents.length, insertedIds: {} };
  };
  Assignment.find = () => ({
    populate() { return this; },
    sort() { return Promise.resolve(inserted); },
  });
  t.after(() => {
    originals.forEach(([model, method, implementation]) => { model[method] = implementation; });
    Assignment.collection.insertMany = originalCollectionInsertMany;
    Assignment.find = originalFind;
  });

  const response = {
    status(code) { this.statusCode = code; return this; },
    json(payload) { controllerResponse = payload; return this; },
  };
  await withTenantContext({ organizationId, branchId }, () => createAssignment({
    body: {
      teacherId: String(teacherId),
      title: "Mathematics Class 1",
      description: "Weekly teaching allocation",
      allocations: [{ classId: String(classId), subjectId: String(subjectId) }],
    },
    academicYear: { _id: academicYearId },
    user: { id: String(objectId()), organizationId, branchId },
  }, response));

  assert.equal(response.statusCode, 201);
  assert.equal(controllerResponse.success, true);
  assert.equal(inserted.length, 1);
  assert.equal(String(inserted[0].organizationId), String(organizationId));
  assert.equal(String(inserted[0].branchId), String(branchId));
  assert.equal(inserted[0].title, "Mathematics Class 1");
});

test("bulkWrite tenant middleware scopes operations using Mongoose 9 arguments", async (t) => {
  const organizationId = objectId();
  const branchId = objectId();
  const originalBulkWrite = Assignment.collection.bulkWrite;
  const originalFind = Assignment.find;
  const originalFindOne = Assignment.findOne;
  let writtenOperations;
  Assignment.collection.bulkWrite = async (operations) => {
    writtenOperations = operations;
    return { acknowledged: true, insertedCount: 1 };
  };
  Assignment.find = () => ({
    limit() { return this; },
    lean: async () => [],
  });
  Assignment.findOne = () => ({ lean: async () => null });
  t.after(() => {
    Assignment.collection.bulkWrite = originalBulkWrite;
    Assignment.find = originalFind;
    Assignment.findOne = originalFindOne;
  });

  await withTenantContext({ organizationId, branchId }, async () => await Assignment.bulkWrite([{
    insertOne: {
      document: {
        teacherId: objectId(),
        classId: objectId(),
        subjectId: objectId(),
      },
    },
  }]));

  const document = writtenOperations[0].insertOne.document;
  assert.equal(String(document.organizationId), String(organizationId));
  assert.equal(String(document.branchId), String(branchId));
});
