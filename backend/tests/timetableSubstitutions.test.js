const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const TimetableEntry = require("../models/TimetableEntry");
const Substitution = require("../models/Substitution");
const User = require("../models/User");
const { getFreeTeachers } = require("../controllers/timetableController");

const objectId = () => new mongoose.Types.ObjectId();
const responseCapture = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("free substitute lookup excludes the original, scheduled, and already-substituting teachers", async (t) => {
  const entryId = objectId();
  const originalTeacherId = objectId();
  const scheduledTeacherId = objectId();
  const substitutedTeacherId = objectId();
  const freeTeacherId = objectId();
  const originals = [
    [TimetableEntry, "findOne", TimetableEntry.findOne],
    [TimetableEntry, "find", TimetableEntry.find],
    [Substitution, "find", Substitution.find],
    [User, "find", User.find],
  ];
  let scheduleFilter;
  let substitutionFilter;
  let userFilter;

  TimetableEntry.findOne = async () => ({
    _id: entryId,
    teacherId: originalTeacherId,
    day: "monday",
    periodOrder: 1,
  });
  TimetableEntry.find = (filter) => {
    scheduleFilter = filter;
    return { distinct: async () => [scheduledTeacherId] };
  };
  Substitution.find = (filter) => {
    substitutionFilter = filter;
    return { distinct: async () => [substitutedTeacherId] };
  };
  User.find = (filter) => {
    userFilter = filter;
    return {
      select() { return this; },
      sort() { return this; },
      lean: async () => [
        { _id: originalTeacherId, name: "Original" },
        { _id: scheduledTeacherId, name: "Scheduled" },
        { _id: substitutedTeacherId, name: "Already substituting" },
        { _id: freeTeacherId, name: "Free" },
      ],
    };
  };
  t.after(() => originals.forEach(([model, method, implementation]) => {
    model[method] = implementation;
  }));

  const response = responseCapture();
  await getFreeTeachers({
    user: {
      roleName: "Org Admin",
      organizationId: objectId(),
      branchId: objectId(),
    },
    academicYear: { _id: objectId() },
    query: { entryId: String(entryId), date: "2026-11-30" },
  }, response);

  assert.equal(response.statusCode, null);
  assert.deepEqual(response.body.data.map((teacher) => String(teacher._id)), [String(freeTeacherId)]);
  assert.equal(scheduleFilter.day, "monday");
  assert.equal(String(scheduleFilter.periodOrder), "1");
  assert.equal(substitutionFilter.date.toISOString(), "2026-11-30T00:00:00.000Z");
  assert.equal(userFilter.role, "teacher");
});
