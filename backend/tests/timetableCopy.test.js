const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
require("../plugins/registerTenantPlugin");

const Class = require("../models/Class");
const PeriodTemplate = require("../models/PeriodTemplate");
const TimetableEntry = require("../models/TimetableEntry");
const { withTenantContext } = require("../plugins/tenantScope");
const { copyClassTimetable } = require("../controllers/timetableController");

test("copy reports the exact scoped destination entry count", async (t) => {
  const organizationId = new mongoose.Types.ObjectId();
  const branchId = new mongoose.Types.ObjectId();
  const academicYearId = new mongoose.Types.ObjectId();
  const sourceClassId = new mongoose.Types.ObjectId();
  const targetClassId = new mongoose.Types.ObjectId();
  const templateId = new mongoose.Types.ObjectId();
  const originals = [
    [Class, "findById", Class.findById],
    [PeriodTemplate, "findOne", PeriodTemplate.findOne],
    [TimetableEntry, "find", TimetableEntry.find],
    [TimetableEntry, "exists", TimetableEntry.exists],
  ];
  let destinationFilter;
  Class.findById = (id) => ({
    populate: async () => ({
      _id: new mongoose.Types.ObjectId(String(id)),
      className: id === sourceClassId ? "7" : "8",
      section: "A",
    }),
  });
  PeriodTemplate.findOne = async () => ({ _id: templateId });
  TimetableEntry.find = (filter) => {
    destinationFilter = filter;
    return { lean: async () => [{ _id: new mongoose.Types.ObjectId() }, { _id: new mongoose.Types.ObjectId() }] };
  };
  TimetableEntry.exists = async () => true;
  t.after(() => originals.forEach(([model, method, implementation]) => { model[method] = implementation; }));

  const response = {
    statusCode: null,
    body: null,
    status(statusCode) { this.statusCode = statusCode; return this; },
    json(body) { this.body = body; return this; },
  };
  await withTenantContext({ organizationId, branchId }, () => copyClassTimetable({
    user: { organizationId, branchId, roleName: "Org Admin" },
    academicYear: { _id: academicYearId },
    body: {
      sourceClassId: String(sourceClassId),
      targetClassId: String(targetClassId),
      templateId: String(templateId),
    },
  }, response));

  assert.equal(response.statusCode, 409);
  assert.equal(response.body.code, "TIMETABLE_TARGET_NOT_EMPTY");
  assert.equal(response.body.existingCount, 2);
  assert.deepEqual(destinationFilter, {
    organizationId,
    branchId,
    academicYearId,
    classId: targetClassId,
    section: "A",
    schoolId: branchId,
  });
});
