const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
require("../plugins/registerTenantPlugin");
const CalendarEvent = require("../models/CalendarEvent");
const SchoolSettings = require("../models/SchoolSettings");
const teacherScope = require("../services/teacherScope");
const portalAccess = require("../services/portalAccess");
const originalGetTeacherScope = teacherScope.getTeacherScope;
const originalGetPortalChildren = portalAccess.getPortalChildren;
teacherScope.getTeacherScope = async (user) => ({
  classTeacherOf: [{ _id: user.testClassId }],
  teachingMap: [],
  allowedStudentIds: [],
});
portalAccess.getPortalChildren = async (req) => [{
  enrollment: { classId: req.user.testClassId },
}];
const attendanceController = require("../controllers/attendanceController");
const calendarEventController = require("../controllers/calendarEventController");
const { getDayOff, getTenantCalendarEvents, getWeeklyOffs } = require("../services/calendarEvents");

let mongo;
const organizationId = new mongoose.Types.ObjectId();
const otherOrganizationId = new mongoose.Types.ObjectId();
const branchId = new mongoose.Types.ObjectId();
const otherBranchId = new mongoose.Types.ObjectId();
const academicYearId = new mongoose.Types.ObjectId();
const createdBy = new mongoose.Types.ObjectId();

before(async () => {
  mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([CalendarEvent.init(), SchoolSettings.init()]);
});

after(async () => {
  teacherScope.getTeacherScope = originalGetTeacherScope;
  portalAccess.getPortalChildren = originalGetPortalChildren;
  if (!mongo) return;
  await mongoose.disconnect();
  await mongo.stop();
});

test("calendar queries include branch-wide events but isolate organizations and branches", async () => {
  await CalendarEvent.create([
    {
      organizationId,
      branchId,
      academicYearId,
      createdBy,
      title: "Branch holiday",
      type: "holiday",
      startDate: "2027-01-04",
      endDate: "2027-01-04",
      isHoliday: true,
    },
    {
      organizationId,
      branchId: null,
      academicYearId,
      createdBy,
      title: "All branches",
      type: "event",
      startDate: "2027-01-04",
      endDate: "2027-01-04",
    },
    {
      organizationId,
      branchId: otherBranchId,
      academicYearId,
      createdBy,
      title: "Other branch",
      type: "event",
      startDate: "2027-01-04",
      endDate: "2027-01-04",
    },
    {
      organizationId: otherOrganizationId,
      branchId,
      academicYearId,
      createdBy,
      title: "Other organization",
      type: "event",
      startDate: "2027-01-04",
      endDate: "2027-01-04",
    },
  ]);
  const events = await getTenantCalendarEvents({
    organizationId,
    branchId,
    academicYearId,
    fromDate: "2027-01-04",
    toDate: "2027-01-04",
  });
  assert.deepEqual(events.map((event) => event.title).sort(), ["All branches", "Branch holiday"]);
});

test("holiday and weekly-off availability is calculated only in the tenant branch", async () => {
  await SchoolSettings.create({
    organizationId,
    branchId,
    key: "school",
    schoolName: "Test School",
    weeklyOffs: { weekdays: [0], nthWeekdays: [{ weekday: 6, occurrence: 2 }] },
  });
  const savedWeeklyOffs = await getWeeklyOffs({ organizationId, branchId });
  assert.deepEqual(savedWeeklyOffs.weekdays, [0]);
  assert.deepEqual(
    savedWeeklyOffs.nthWeekdays.map(({ weekday, occurrence }) => ({ weekday, occurrence })),
    [{ weekday: 6, occurrence: 2 }],
  );
  const holiday = await getDayOff({
    organizationId,
    branchId,
    academicYearId,
    date: "2027-01-04",
  });
  assert.equal(holiday.isHoliday, true);
  assert.equal(holiday.title, "Branch holiday");

  const sunday = await getDayOff({
    organizationId,
    branchId,
    academicYearId,
    date: "2027-01-10",
    includeEvents: false,
  });
  assert.equal(sunday.isWeeklyOff, true);
  assert.equal(sunday.isHoliday, false);

  const otherBranch = await getDayOff({
    organizationId,
    branchId: otherBranchId,
    academicYearId,
    date: "2027-01-04",
  });
  assert.equal(otherBranch, null);
});

test("attendance rejects a holiday for teachers and requires an administrator override reason", async () => {
  const academicYear = {
    _id: academicYearId,
    startDate: new Date("2027-01-01T00:00:00.000Z"),
    endDate: new Date("2027-12-31T23:59:59.999Z"),
  };
  const request = (role, roleName, body = {}) => {
    const classId = new mongoose.Types.ObjectId().toString();
    return {
      user: {
        id: createdBy,
        role,
        roleName,
        organizationId,
        branchId,
        moduleAvailability: { events: true },
        ...(role === "teacher" && { testClassId: classId }),
      },
      academicYear,
      body: {
        classId,
        subjectId: new mongoose.Types.ObjectId().toString(),
        date: "2027-01-04",
        records: [{ studentId: new mongoose.Types.ObjectId().toString(), status: "present" }],
        ...body,
      },
    };
  };
  const response = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });

  const teacherResponse = response();
  await attendanceController.markAttendance(request("teacher", "Teacher"), teacherResponse);
  assert.equal(teacherResponse.statusCode, 409);
  assert.equal(teacherResponse.body.code, "SCHOOL_DAY_OFF");

  const outsideClassRequest = request("teacher", "Teacher");
  outsideClassRequest.user.testClassId = new mongoose.Types.ObjectId().toString();
  const outsideClassResponse = response();
  await attendanceController.markAttendance(outsideClassRequest, outsideClassResponse);
  assert.equal(outsideClassResponse.statusCode, 403);

  const adminResponse = response();
  await attendanceController.markAttendance(request("admin", "Org Admin"), adminResponse);
  assert.equal(adminResponse.statusCode, 400);
  assert.equal(adminResponse.body.code, "OVERRIDE_REASON_REQUIRED");
});

test("teacher and portal calendar reads filter class and role audiences", async () => {
  const allowedClassId = new mongoose.Types.ObjectId();
  const unrelatedClassId = new mongoose.Types.ObjectId();
  await CalendarEvent.create([
    ["Everyone", "all", []],
    ["Teachers only", "teachers", []],
    ["Students and parents", "students_parents", []],
    ["My class", "selected_classes", [allowedClassId]],
    ["Other class", "selected_classes", [unrelatedClassId]],
  ].map(([title, audience, classIds]) => ({
    organizationId,
    branchId,
    academicYearId,
    createdBy,
    title,
    type: "event",
    startDate: "2027-01-05",
    endDate: "2027-01-05",
    audience,
    classIds,
  })));

  const readEvents = async (role) => {
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    await calendarEventController.listEvents({
      user: {
        role,
        roleName: role === "teacher" ? "Teacher" : "Student",
        organizationId,
        branchId,
        testClassId: allowedClassId,
      },
      academicYear: { _id: academicYearId },
      query: { from: "2027-01-05", to: "2027-01-05" },
    }, response);
    assert.equal(response.statusCode, 200);
    return response.body.data.map((event) => event.title).sort();
  };

  assert.deepEqual(await readEvents("teacher"), ["Everyone", "My class", "Teachers only"]);
  assert.deepEqual(await readEvents("student"), ["Everyone", "My class", "Students and parents"]);
});
