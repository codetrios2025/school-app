const assert = require("node:assert/strict");
const { after, before, beforeEach, test } = require("node:test");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
require("../plugins/registerTenantPlugin");

const User = require("../models/User");
const Staff = require("../models/Staff");
const SchoolSettings = require("../models/SchoolSettings");
const CalendarEvent = require("../models/CalendarEvent");
const StaffAttendance = require("../models/StaffAttendance");
const StaffAttendanceMonthLock = require("../models/StaffAttendanceMonthLock");
const StaffAttendanceSettings = require("../models/StaffAttendanceSettings");
const LeaveType = require("../models/LeaveType");
const LeaveBalance = require("../models/LeaveBalance");
const LeaveRequest = require("../models/LeaveRequest");
const LeaveAttachment = require("../models/LeaveAttachment");
const LeaveSettings = require("../models/LeaveSettings");
const AuditEntry = require("../models/AuditEntry");
const UserNotification = require("../models/UserNotification");
const controller = require("../controllers/staffHrController");
const teacherController = require("../controllers/teacherController");
const { authorize } = require("../middleware/authMiddleware");
const { SYSTEM_ROLE_BY_NAME } = require("../constants/rolePermissions");
const {
  calculateLeaveDays,
  dateKeyInTimezone,
  formatAttendanceStatus,
  parseCsv,
  suggestAttendanceStatus,
} = require("../services/staffHr");
const { employmentStatus, isWithinEmployment } = require("../services/employment");

let mongo;
let sequence = 0;
const organizationId = new mongoose.Types.ObjectId();
const otherOrganizationId = new mongoose.Types.ObjectId();
const branchId = new mongoose.Types.ObjectId();
const otherBranchId = new mongoose.Types.ObjectId();
const academicYearId = new mongoose.Types.ObjectId();

before(async () => {
  mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([
    User.init(),
    Staff.init(),
    SchoolSettings.init(),
    CalendarEvent.init(),
    StaffAttendance.init(),
    StaffAttendanceMonthLock.init(),
    StaffAttendanceSettings.init(),
    LeaveType.init(),
    LeaveBalance.init(),
    LeaveRequest.init(),
    LeaveAttachment.init(),
    LeaveSettings.init(),
    AuditEntry.init(),
    UserNotification.init(),
  ]);
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Staff.deleteMany({}),
    SchoolSettings.deleteMany({}),
    CalendarEvent.deleteMany({}),
    StaffAttendance.deleteMany({}),
    StaffAttendanceMonthLock.deleteMany({}),
    StaffAttendanceSettings.deleteMany({}),
    LeaveType.deleteMany({}),
    LeaveBalance.deleteMany({}),
    LeaveRequest.deleteMany({}),
    LeaveAttachment.deleteMany({}),
    LeaveSettings.deleteMany({}),
    AuditEntry.collection.deleteMany({}),
    UserNotification.deleteMany({}),
  ]);
});

after(async () => {
  if (!mongo) return;
  await mongoose.disconnect();
  await mongo.stop();
});

const makeUser = async ({ organization = organizationId, branch = branchId, role = "teacher" } = {}) => {
  sequence += 1;
  return User.create({
    name: "Employee Name",
    email: `employee-${sequence}@example.com`,
    password: "password123",
    role,
    organizationId: organization,
    branchId: branch,
    schoolId: branch,
    branchIds: [branch],
    defaultBranchId: branch,
    status: "active",
  });
};

const userContext = (user, roleName = "Teacher") => ({
  id: String(user._id),
  name: user.name,
  role: user.role,
  roleName,
  organizationId: user.organizationId,
  branchId: user.branchId,
});

const makeReq = (user, { roleName, body = {}, query = {}, params = {} } = {}) => ({
  user: userContext(user, roleName || (user.role === "admin" ? "HR Manager" : "Teacher")),
  body,
  query,
  params,
  academicYear: {
    _id: academicYearId,
    startDate: new Date("2026-01-01T00:00:00.000Z"),
    endDate: new Date("2026-12-31T00:00:00.000Z"),
  },
  app: { get: () => null },
  ip: "127.0.0.1",
  get: () => "staffHr.test",
});

const makeRes = () => ({
  statusCode: 200,
  body: null,
  headers: {},
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  setHeader(name, value) { this.headers[name] = value; },
  type(contentType) { this.contentType = contentType; return this; },
  send(body) { this.body = body; return this; },
});

const rejectDuplicateUpsertFields = (Model, methodName) => {
  const original = Model[methodName];
  Model[methodName] = async function rejectDuplicateFields(filter, update, ...options) {
    const insertFields = Object.keys(update?.$setOnInsert || {});
    const duplicates = Object.keys(filter || {}).filter((field) => insertFields.includes(field));
    if (duplicates.length) {
      throw new Error(`Plan executor error during findAndModify: path '${duplicates[0]}' is matched twice`);
    }
    return original.call(this, filter, update, ...options);
  };
  return () => { Model[methodName] = original; };
};

const setupBranchCalendar = async (organization = organizationId, branch = branchId) => {
  await SchoolSettings.updateOne(
    { organizationId: organization, branchId: branch, key: "school" },
    { $set: { schoolName: "Test School", weeklyOffs: { weekdays: [], nthWeekdays: [] } }, $setOnInsert: { organizationId: organization, branchId: branch, key: "school" } },
    { upsert: true },
  );
};

test("leave day counts skip calendar days off and validate half-day requests", () => {
  const daysOff = new Map([["2026-06-02", { isHoliday: true }], ["2026-06-03", { isWeeklyOff: true }]]);
  assert.equal(calculateLeaveDays({ fromDate: "2026-06-01", toDate: "2026-06-04", daysOff }), 2);
  assert.equal(calculateLeaveDays({ fromDate: "2026-06-01", toDate: "2026-06-01", halfDay: true }), 0.5);
  assert.throws(
    () => calculateLeaveDays({ fromDate: "2026-06-01", toDate: "2026-06-02", halfDay: true }),
    /half-day request must be for one working day/,
  );
});

test("server-time helper uses branch timezone, late suggestions honor grace, and CSV handles quotes", () => {
  const date = new Date("2026-06-01T03:05:00.000Z");
  assert.equal(dateKeyInTimezone(date, "Asia/Kolkata"), "2026-06-01");
  assert.equal(suggestAttendanceStatus(date, { shiftStartTime: "09:00", graceMinutes: 10, timezone: "Asia/Kolkata" }), "present");
  assert.equal(suggestAttendanceStatus(new Date("2026-06-01T04:11:00.000Z"), { shiftStartTime: "09:00", graceMinutes: 0, timezone: "Asia/Kolkata" }), "late");
  assert.deepEqual(parseCsv('EmployeeID,Status,Note\r\nEMP-1,Present,"on time, thank you"'), [
    { employeeid: "EMP-1", status: "Present", note: "on time, thank you" },
  ]);
});

test("employment bounds are inclusive and expose a distinct status outside employment", () => {
  const employee = { joiningDate: "2026-06-15", leavingDate: "2026-06-30" };
  assert.equal(isWithinEmployment(employee, "2026-06-14"), false);
  assert.equal(isWithinEmployment(employee, "2026-06-15"), true);
  assert.equal(isWithinEmployment(employee, "2026-06-30"), true);
  assert.equal(isWithinEmployment(employee, "2026-07-01"), false);
  assert.equal(employmentStatus(employee, "2026-06-14"), "not_joined");
  assert.equal(employmentStatus(employee, "2026-07-01"), "left");
  assert.equal(isWithinEmployment({}, "2026-06-15"), true);
});

test("HR Manager and Accountant templates contain the requested Part A and payroll permissions", () => {
  const hr = SYSTEM_ROLE_BY_NAME.get("HR Manager").permissions;
  const accountant = SYSTEM_ROLE_BY_NAME.get("Accountant").permissions;
  assert.ok(hr.some((permission) => permission.module === "staff_attendance" && permission.action === "edit"));
  assert.ok(hr.some((permission) => permission.module === "leave" && permission.action === "edit"));
  assert.ok(accountant.some((permission) => permission.module === "payroll" && permission.action === "view"));
});

test("teacher is denied the staff attendance management authorization", () => {
  const permissions = SYSTEM_ROLE_BY_NAME.get("Teacher").permissions;
  const req = {
    user: {
      userType: "tenant",
      role: "teacher",
      roleName: "Teacher",
      permissions,
      moduleAvailability: { staff_attendance: true },
      tenantReadOnly: false,
    },
    method: "GET",
    originalUrl: "/api/staff-hr/today",
  };
  const res = makeRes();
  let continued = false;
  authorize("staff_attendance", "view", { legacyRoles: ["admin"] })(req, res, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(res.statusCode, 403);
});

test("staff attendance and leave list endpoints initialize and load for a new branch", async () => {
  await setupBranchCalendar();
  await makeUser();
  const admin = await makeUser({ role: "admin" });
  const req = makeReq(admin, { roleName: "HR Manager" });
  const endpoints = [
    ["attendance settings", controller.getAttendanceSettings],
    ["daily attendance", controller.getTodayAttendance],
    ["leave types", controller.listLeaveTypes],
    ["leave settings", controller.getLeaveSettings],
    ["leave requests", controller.listLeaveRequests],
    ["leave balances", controller.listLeaveBalances],
  ];

  for (const [label, handler] of endpoints) {
    const res = makeRes();
    await handler(req, res);
    assert.equal(res.statusCode, 200, `${label}: ${JSON.stringify(res.body)}`);
  }
});

test("staff HR upserts avoid repeating tenant keys in insert values", async () => {
  await setupBranchCalendar();
  const teacher = await makeUser();
  const admin = await makeUser({ role: "admin" });
  const req = makeReq(admin, { roleName: "HR Manager" });
  const restore = [
    rejectDuplicateUpsertFields(StaffAttendanceSettings, "findOneAndUpdate"),
    rejectDuplicateUpsertFields(LeaveSettings, "findOneAndUpdate"),
    rejectDuplicateUpsertFields(LeaveType, "updateOne"),
    rejectDuplicateUpsertFields(StaffAttendance, "findOneAndUpdate"),
  ];

  try {
    const handlers = [
      [controller.getAttendanceSettings, req],
      [controller.getTodayAttendance, req],
      [controller.getLeaveSettings, req],
      [controller.listLeaveTypes, req],
      [controller.markAttendance, makeReq(admin, { roleName: "HR Manager", body: {
        date: "2026-06-01",
        entries: [{ employeeType: "teacher", employeeId: String(teacher._id), status: "present" }],
      } })],
    ];
    for (const [handler, handlerReq] of handlers) {
      const res = makeRes();
      await handler(handlerReq, res);
      assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    }
  } finally {
    restore.forEach((restoreMethod) => restoreMethod());
  }
});

test("attendance excludes holidays and weekly offs and requires audited reasons after a month lock", async () => {
  await setupBranchCalendar();
  const teacher = await makeUser();
  const sundayReq = makeReq(teacher, { body: { date: "2026-06-07", entries: [{ employeeType: "teacher", employeeId: String(teacher._id), status: "present" }] } });
  await SchoolSettings.updateOne({ organizationId, branchId, key: "school" }, { $set: { "weeklyOffs.weekdays": [0] } });
  const holiday = await CalendarEvent.create({
    organizationId,
    branchId,
    academicYearId,
    createdBy: teacher._id,
    title: "School holiday",
    type: "holiday",
    startDate: "2026-06-08",
    endDate: "2026-06-08",
    isHoliday: true,
  });
  const sundayResponse = makeRes();
  await controller.markAttendance(sundayReq, sundayResponse);
  assert.equal(sundayResponse.statusCode, 409);

  const holidayResponse = makeRes();
  await controller.markAttendance(makeReq(teacher, { body: {
    date: "2026-06-08",
    entries: [{ employeeType: "teacher", employeeId: String(teacher._id), status: "present" }],
  } }), holidayResponse);
  assert.equal(holidayResponse.statusCode, 409);
  assert.ok(holiday._id);

  await StaffAttendanceMonthLock.create({
    organizationId,
    branchId,
    academicYearId,
    month: "2026-06",
    lockedBy: teacher._id,
  });
  const lockedResponse = makeRes();
  await controller.markAttendance(makeReq(teacher, { body: {
    date: "2026-06-09",
    entries: [{ employeeType: "teacher", employeeId: String(teacher._id), status: "present" }],
  } }), lockedResponse);
  assert.equal(lockedResponse.statusCode, 409);

  const reasonResponse = makeRes();
  await controller.markAttendance(makeReq(teacher, { body: {
    date: "2026-06-09",
    reason: "Biometric reader correction",
    entries: [{ employeeType: "teacher", employeeId: String(teacher._id), status: "present" }],
  } }), reasonResponse);
  assert.equal(reasonResponse.statusCode, 200, JSON.stringify(reasonResponse.body));
  const audit = await AuditEntry.findOne({
    organizationId,
    module: "staff_attendance",
    entityType: "StaffAttendance",
    summary: /2026-06-09/,
  });
  assert.ok(audit);
  assert.equal(String(audit.actorId), String(teacher._id));
  assert.equal(audit.after.reason, "Biometric reader correction");
});

test("employee check-in uses server time and rejects a second check-in", async () => {
  await setupBranchCalendar();
  const teacher = await makeUser();
  await StaffAttendanceSettings.create({
    organizationId,
    branchId,
    academicYearId,
    selfCheckInEnabled: true,
    timezone: "Asia/Kolkata",
    shiftStartTime: "00:00",
    graceMinutes: 0,
  });
  const first = makeRes();
  await controller.checkIn(makeReq(teacher), first);
  assert.equal(first.statusCode, 201, JSON.stringify(first.body));
  assert.ok(first.body.data.checkIn instanceof Date);
  const second = makeRes();
  await controller.checkIn(makeReq(teacher), second);
  assert.equal(second.statusCode, 409);
});

  test("attendance omits pre-join employees from the editable list and rejects manual and imported rows", async () => {
    await setupBranchCalendar();
    const teacher = await makeUser();
    teacher.teacherProfile = {
      employeeId: "T-100",
      joiningDate: new Date("2026-06-15T00:00:00.000Z"),
      leavingDate: new Date("2026-06-30T00:00:00.000Z"),
    };
    await teacher.save();
    const staff = await Staff.create({
      organizationId,
      branchId,
      employeeId: "S-100",
      name: "Joined Staff",
      email: "joined-staff@example.com",
      designation: "Clerk",
      joiningDate: new Date("2026-06-01T00:00:00.000Z"),
    });
    const admin = await makeUser({ role: "admin" });

    const daily = makeRes();
    await controller.getTodayAttendance(makeReq(admin, { roleName: "HR Manager", query: { date: "2026-06-14" } }), daily);
    assert.equal(daily.statusCode, 200, JSON.stringify(daily.body));
    assert.equal(daily.body.data.length, 1);
    assert.equal(daily.body.data[0].employeeId, "S-100");
    assert.equal(daily.body.notYetJoined.length, 1);
    assert.equal(daily.body.notYetJoined[0].joiningDate, "2026-06-15");

    const mark = makeRes();
    await controller.markAttendance(makeReq(admin, {
      roleName: "HR Manager",
      body: {
        date: "2026-06-14",
        entries: [
          { employeeType: "staff", employeeId: String(staff._id), status: "present" },
          { employeeType: "teacher", employeeId: String(teacher._id), status: "present" },
        ],
      },
    }), mark);
    assert.equal(mark.statusCode, 400);
    assert.match(mark.body.message, /before.*joining date 2026-06-15/i);
    assert.equal(await StaffAttendance.countDocuments({ organizationId, branchId, date: "2026-06-14" }), 0);

    const preview = makeRes();
    await controller.previewAttendanceImport(makeReq(admin, {
      roleName: "HR Manager",
      body: { date: "2026-06-14", csv: "EmployeeID,Status\nS-100,Present\nT-100,Present" },
    }), preview);
    assert.equal(preview.statusCode, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.validCount, 1);
    assert.match(preview.body.data[1].error, /before joining date 2026-06-15/i);

    const register = makeRes();
    await controller.getAttendanceRegister(makeReq(admin, {
      roleName: "HR Manager",
      query: { month: "2026-06" },
    }), register);
    assert.equal(register.statusCode, 200, JSON.stringify(register.body));
    const teacherRow = register.body.data.find((item) => item.employeeType === "teacher");
    const day = teacherRow.days.find((item) => item.date === "2026-06-14");
    assert.equal(day.status, "not_joined");
    assert.equal(day.editable, false);
    assert.equal(teacherRow.summary.workingDays, 16);
    const afterLeaving = makeRes();
    await controller.markAttendance(makeReq(admin, {
      roleName: "HR Manager",
      body: {
        date: "2026-07-01",
        entries: [{ employeeType: "teacher", employeeId: String(teacher._id), status: "present" }],
      },
    }), afterLeaving);
    assert.equal(afterLeaving.statusCode, 400);
    assert.match(afterLeaving.body.message, /after.*leaving date 2026-06-30/i);
  });

  test("leave requests reject every date before joining for employees and HR on their behalf", async () => {
    await setupBranchCalendar();
    const teacher = await makeUser();
    teacher.teacherProfile = {
      joiningDate: new Date("2026-06-15T00:00:00.000Z"),
      leavingDate: new Date("2026-06-15T00:00:00.000Z"),
    };
    await teacher.save();
    const admin = await makeUser({ role: "admin" });
    const type = await LeaveType.create({
      organizationId,
      branchId,
      name: "Unpaid",
      daysPerYear: 0,
      paid: false,
      applicableTo: ["teacher"],
    });
    const body = {
      leaveTypeId: String(type._id),
      fromDate: "2026-06-14",
      toDate: "2026-06-15",
      reason: "Employment date guard",
    };
    const own = makeRes();
    await controller.createLeaveRequest(makeReq(teacher, { body }), own);
    assert.equal(own.statusCode, 400);
    assert.match(own.body.message, /before.*joining date 2026-06-15/i);

    const onBehalf = makeRes();
    await controller.createLeaveRequestOnBehalf(makeReq(admin, {
      roleName: "HR Manager",
      body: { ...body, employeeType: "teacher", employeeId: String(teacher._id) },
    }), onBehalf);
    assert.equal(onBehalf.statusCode, 400);
    assert.match(onBehalf.body.message, /before.*joining date 2026-06-15/i);

    const afterLeaving = makeRes();
    await controller.createLeaveRequest(makeReq(teacher, { body: {
      ...body,
      fromDate: "2026-06-16",
      toDate: "2026-06-16",
    } }), afterLeaving);
    assert.equal(afterLeaving.statusCode, 400);
    assert.match(afterLeaving.body.message, /after.*leaving date 2026-06-15/i);
  });

  test("annual Casual leave is prorated from a mid-year joining month by default", async () => {
    await setupBranchCalendar();
    const teacher = await makeUser();
    teacher.teacherProfile = { joiningDate: new Date("2026-07-15T00:00:00.000Z") };
    await teacher.save();
    const type = await LeaveType.create({
      organizationId,
      branchId,
      name: "Casual",
      daysPerYear: 12,
      paid: true,
      applicableTo: ["teacher"],
    });
    const response = makeRes();
    await controller.getMyHr(makeReq(teacher, { query: { month: "7", year: "2026" } }), response);
    assert.equal(response.statusCode, 200, JSON.stringify(response.body));
    const balance = response.body.data.leaveBalances.find((item) => String(item._id) === String(type._id));
    assert.equal(balance.accrued, 6);
    assert.equal(balance.prorated, true);
    assert.match(balance.prorationNote, /2026-07-15/);
  });

  test("employment conflict report is read-only and selected removal is audited as delete", async () => {
    await setupBranchCalendar();
    const admin = await makeUser({ role: "admin" });
    const staff = await Staff.create({
      organizationId,
      branchId,
      employeeId: "S-100",
      name: "Staff Member",
      email: "staff@example.com",
      designation: "Clerk",
      joiningDate: new Date("2026-06-15T00:00:00.000Z"),
    });
    const type = await LeaveType.create({
      organizationId,
      branchId,
      name: "Unpaid",
      daysPerYear: 0,
      paid: false,
      applicableTo: ["staff"],
    });
    const attendance = await StaffAttendance.create({
      organizationId,
      branchId,
      academicYearId,
      date: "2026-06-14",
      employeeType: "staff",
      employeeId: staff._id,
      status: "present",
    });
    const leave = await LeaveRequest.create({
      organizationId,
      branchId,
      academicYearId,
      employeeType: "staff",
      employeeId: staff._id,
      leaveTypeId: type._id,
      fromDate: "2026-06-13",
      toDate: "2026-06-15",
      days: 3,
      reason: "Legacy record",
      requestedBy: admin._id,
    });

    const report = makeRes();
    await controller.getEmploymentConflicts(makeReq(admin, { roleName: "HR Manager" }), report);
    assert.equal(report.statusCode, 200, JSON.stringify(report.body));
    assert.equal(report.body.count, 2);
    assert.deepEqual(new Set(report.body.data.map((item) => item.recordType)), new Set(["attendance", "leave"]));
    assert.ok(await StaffAttendance.exists({ _id: attendance._id }));
    assert.ok(await LeaveRequest.exists({ _id: leave._id }));

    const updated = makeRes();
    await controller.updateStaff(makeReq(admin, {
      roleName: "HR Manager",
      params: { id: String(staff._id) },
      body: { joiningDate: "2026-06-16" },
    }), updated);
    assert.equal(updated.statusCode, 409);
    assert.equal(updated.body.conflicts.attendance, 1);
    assert.equal(updated.body.conflicts.leave, 1);
    assert.match(updated.body.action.path, /employment-conflicts/);

    const removal = makeRes();
    await controller.removeEmploymentConflicts(makeReq(admin, {
      roleName: "HR Manager",
      body: {
        records: [{ recordType: "attendance", recordId: String(attendance._id) }],
        reason: "Confirmed erroneous legacy entry",
      },
    }), removal);
    assert.equal(removal.statusCode, 200, JSON.stringify(removal.body));
    assert.equal(removal.body.data.removed, 1);
    assert.equal(await StaffAttendance.exists({ _id: attendance._id }), null);
    assert.ok(await LeaveRequest.exists({ _id: leave._id }));
    const audit = await AuditEntry.findOne({ entityId: String(attendance._id) });
    assert.equal(audit.action, "delete");
    assert.equal(audit.after.reason, "Confirmed erroneous legacy entry");
  });

  test("teacher joining date changes are blocked when historical HR records conflict", async () => {
    const teacher = await makeUser();
    teacher.teacherProfile = { joiningDate: new Date("2026-06-15T00:00:00.000Z") };
    await teacher.save();
    await StaffAttendance.create({
      organizationId,
      branchId,
      academicYearId,
      date: "2026-06-14",
      employeeType: "teacher",
      employeeId: teacher._id,
      status: "present",
    });
    const response = makeRes();
    await teacherController.updateTeacher(makeReq(teacher, {
      params: { id: String(teacher._id) },
      body: {
        name: teacher.name,
        email: teacher.email,
        teacherProfile: { joiningDate: "2026-06-16" },
      },
    }), response);
    assert.equal(response.statusCode, 409);
    assert.equal(response.body.conflicts.attendance, 1);
    assert.match(response.body.action.path, /employment-conflicts/);
    const unchanged = await User.findById(teacher._id).lean();
    assert.equal(unchanged.teacherProfile.joiningDate.toISOString().slice(0, 10), "2026-06-15");
  });

  test("My HR calendar overrides legacy attendance outside employment dates", async () => {
    await setupBranchCalendar();
    const teacher = await makeUser();
    teacher.teacherProfile = {
      joiningDate: new Date("2026-06-15T00:00:00.000Z"),
      leavingDate: new Date("2026-06-25T00:00:00.000Z"),
    };
    await teacher.save();
    await StaffAttendance.create([
      {
        organizationId,
        branchId,
        academicYearId,
        date: "2026-06-10",
        employeeType: "teacher",
        employeeId: teacher._id,
        status: "present",
      },
      {
        organizationId,
        branchId,
        academicYearId,
        date: "2026-06-20",
        employeeType: "teacher",
        employeeId: teacher._id,
        status: "late",
      },
    ]);
    const response = makeRes();
    await controller.getMyHr(makeReq(teacher, { query: { month: "6", year: "2026" } }), response);
    assert.equal(response.statusCode, 200, JSON.stringify(response.body));
    const days = new Map(response.body.data.calendarDays.map((day) => [day.date, day]));
    assert.equal(days.get("2026-06-10").status, "not_joined");
    assert.equal(days.get("2026-06-10").employmentStatus, "not_joined");
    assert.equal(days.get("2026-06-20").status, "late");
    assert.equal(days.get("2026-06-26").status, "left");
    assert.equal(days.get("2026-06-26").employmentStatus, "left");
    assert.equal(response.body.data.attendance.length, 1);
  });

  test("Add Staff rejects malformed and overlong phone values server-side", async () => {
    const admin = await makeUser({ role: "admin" });
    for (const phone of ["jkcsdkjn", "123456789012345678901234"]) {
      const response = makeRes();
      await controller.createStaff(makeReq(admin, {
        roleName: "HR Manager",
        body: {
          name: "New Staff",
          email: `new-${sequence + 1}@example.com`,
          employeeId: `S-${sequence + 1}`,
          designation: "Clerk",
          joiningDate: "2026-06-15",
          phone,
        },
      }), response);
      assert.equal(response.statusCode, 400);
      assert.match(response.body.message, /phone must be 10 digits/i);
    }
    assert.equal(await Staff.countDocuments({ organizationId, branchId }), 0);
  });

  test("Add Staff stores an empty leaving date as null and validates a supplied last working day", async () => {
    const admin = await makeUser({ role: "admin" });
    const created = makeRes();
    await controller.createStaff(makeReq(admin, {
      roleName: "HR Manager",
      body: {
        name: "Working Staff",
        email: "working-staff@example.com",
        employeeId: "S-WORKING",
        designation: "Clerk",
        joiningDate: "2026-06-15",
        leavingDate: "",
      },
    }), created);
    assert.equal(created.statusCode, 201, JSON.stringify(created.body));
    assert.equal(created.body.data.leavingDate, null);

    const earlier = makeRes();
    await controller.updateStaff(makeReq(admin, {
      roleName: "HR Manager",
      params: { id: String(created.body.data._id) },
      body: { leavingDate: "2026-06-14" },
    }), earlier);
    assert.equal(earlier.statusCode, 400);
    assert.match(earlier.body.message, /cannot be before the joining date/i);

    const cleared = makeRes();
    await controller.updateStaff(makeReq(admin, {
      roleName: "HR Manager",
      params: { id: String(created.body.data._id) },
      body: { leavingDate: "  " },
    }), cleared);
    assert.equal(cleared.statusCode, 200, JSON.stringify(cleared.body));
    assert.equal(cleared.body.data.leavingDate, null);
  });

test("employee self-service returns only the signed-in employee's attendance and blocks excess leave", async () => {
  await setupBranchCalendar();
  const teacher = await makeUser();
  const otherTeacher = await makeUser();
  const today = dateKeyInTimezone(new Date(), "Asia/Kolkata");
  await StaffAttendance.create([
    { organizationId, branchId, academicYearId, date: today, employeeType: "teacher", employeeId: teacher._id, status: "present" },
    { organizationId, branchId, academicYearId, date: today, employeeType: "teacher", employeeId: otherTeacher._id, status: "absent" },
  ]);
  const myResponse = makeRes();
  await controller.getMyHr(makeReq(teacher), myResponse);
  assert.equal(myResponse.statusCode, 200, JSON.stringify(myResponse.body));
  assert.equal(myResponse.body.data.attendance.length, 1);
  assert.equal(String(myResponse.body.data.attendance[0].employeeId), String(teacher._id));

  const type = await LeaveType.create({
    organizationId,
    branchId,
    name: "Limited",
    daysPerYear: 1,
    paid: true,
    applicableTo: ["teacher"],
  });
  const requestResponse = makeRes();
  await controller.createLeaveRequest(makeReq(teacher, { body: {
    leaveTypeId: String(type._id),
    fromDate: "2026-06-01",
    toDate: "2026-06-02",
    reason: "Family matter",
  } }), requestResponse);
  assert.equal(requestResponse.statusCode, 409);
  assert.match(requestResponse.body.message, /balance/i);
});

test("leave overlap is blocked and approval debits balance and marks working days On leave", async () => {
  await setupBranchCalendar();
  const teacher = await makeUser();
  const leaveType = await LeaveType.create({
    organizationId,
    branchId,
    name: "Annual",
    daysPerYear: 5,
    paid: true,
    applicableTo: ["teacher"],
  });
  const requestBody = {
    leaveTypeId: String(leaveType._id),
    fromDate: "2026-07-10",
    toDate: "2026-07-10",
    reason: "Personal leave",
  };
  const first = makeRes();
  await controller.createLeaveRequest(makeReq(teacher, { body: requestBody }), first);
  assert.equal(first.statusCode, 201, JSON.stringify(first.body));

  const duplicate = makeRes();
  await controller.createLeaveRequest(makeReq(teacher, { body: requestBody }), duplicate);
  assert.equal(duplicate.statusCode, 409);

  const approver = await makeUser({ role: "admin" });
  await LeaveSettings.updateOne({ organizationId, branchId }, { $set: { firstApprover: "hr_manager" } }, { upsert: true });
  const approval = makeRes();
  await controller.decideLeaveRequest(makeReq(approver, {
    roleName: "HR Manager",
    params: { id: String(first.body.data._id) },
    body: { decision: "approve" },
  }), approval);
  assert.equal(approval.statusCode, 200);
  assert.equal(approval.body.data.status, "approved");
  const attendance = await StaffAttendance.findOne({ organizationId, branchId, employeeId: teacher._id, date: "2026-07-10" });
  assert.equal(attendance.status, "on_leave");
  const balance = await LeaveBalance.findOne({ organizationId, branchId, employeeId: teacher._id, leaveTypeId: leaveType._id });
  assert.equal(balance.used, 1);
  assert.equal(balance.balance, 4);
});

test("leave balance register returns employee details and records durable balance adjustments", async () => {
  await setupBranchCalendar();
  const teacher = await makeUser();
  teacher.teacherProfile = {
    employeeId: "T-100",
    designation: "Senior Teacher",
    department: "Science",
  };
  await teacher.save();
  const admin = await makeUser({ role: "admin" });
  const leaveType = await LeaveType.create({
    organizationId,
    branchId,
    name: "Annual",
    daysPerYear: 12,
    paid: true,
    applicableTo: ["teacher"],
  });
  await LeaveBalance.create({
    organizationId,
    branchId,
    year: 2026,
    employeeType: "teacher",
    employeeId: teacher._id,
    leaveTypeId: leaveType._id,
    opening: 10,
    accrued: 2,
    used: 3,
    adjusted: 1,
    balance: 10,
    adjustments: [{ amount: 1, reason: "Service recognition", adjustedBy: admin._id }],
  });

  const register = makeRes();
  await controller.listLeaveBalances(makeReq(admin, { roleName: "HR Manager" }), register);
  assert.equal(register.statusCode, 200, JSON.stringify(register.body));
  const row = register.body.data.find((item) => String(item.leaveTypeId) === String(leaveType._id));
  assert.equal(row.employeeName, teacher.name);
  assert.equal(row.employeeCode, "T-100");
  assert.equal(row.employeeRole, "Teacher · Senior Teacher");
  assert.equal(row.department, "Science");
  assert.equal(row.adjusted, 1);
  assert.equal(row.adjustments[0].reason, "Service recognition");

  const response = makeRes();
  await controller.adjustLeaveBalance(makeReq(admin, {
    roleName: "HR Manager",
    body: {
      employeeType: "teacher",
      employeeId: String(teacher._id),
      leaveTypeId: String(leaveType._id),
      year: 2026,
      adjustment: 1.5,
      reason: "Carry-over correction",
    },
  }), response);
  assert.equal(response.statusCode, 200, JSON.stringify(response.body));
  const adjusted = await LeaveBalance.findOne({ organizationId, branchId, employeeId: teacher._id, leaveTypeId: leaveType._id });
  assert.equal(adjusted.opening, 10);
  assert.equal(adjusted.adjusted, 2.5);
  assert.equal(adjusted.balance, 11.5);
  assert.equal(adjusted.adjustments.length, 2);
  assert.equal(adjusted.adjustments[1].reason, "Carry-over correction");
});

test("HR can apply for an employee and leave history filters by employee and year", async () => {
  await setupBranchCalendar();
  const teacher = await makeUser();
  const admin = await makeUser({ role: "admin" });
  const leaveType = await LeaveType.create({
    organizationId,
    branchId,
    name: "Unpaid",
    daysPerYear: 0,
    paid: false,
    applicableTo: ["teacher"],
  });
  const created = makeRes();
  await controller.createLeaveRequestOnBehalf(makeReq(admin, {
    body: {
      employeeType: "teacher",
      employeeId: String(teacher._id),
      leaveTypeId: String(leaveType._id),
      fromDate: "2026-07-14",
      toDate: "2026-07-14",
      reason: "HR entered request",
    },
  }), created);
  assert.equal(created.statusCode, 201, JSON.stringify(created.body));
  assert.equal(String(created.body.data.employeeId), String(teacher._id));
  assert.equal(String(created.body.data.requestedBy), String(admin._id));
  assert.ok(await UserNotification.exists({ userId: teacher._id }));

  await LeaveRequest.create({
    organizationId,
    branchId,
    academicYearId,
    employeeType: "teacher",
    employeeId: teacher._id,
    leaveTypeId: leaveType._id,
    fromDate: "2025-07-14",
    toDate: "2025-07-14",
    days: 1,
    reason: "Older request",
    requestedBy: teacher._id,
  });
  const otherTeacher = await makeUser();
  await LeaveRequest.create({
    organizationId,
    branchId,
    academicYearId,
    employeeType: "teacher",
    employeeId: otherTeacher._id,
    leaveTypeId: leaveType._id,
    fromDate: "2026-07-14",
    toDate: "2026-07-14",
    days: 1,
    reason: "Another employee request",
    requestedBy: otherTeacher._id,
  });
  const history = makeRes();
  await controller.listLeaveRequests(makeReq(admin, {
    query: { employeeType: "teacher", employeeId: String(teacher._id), year: "2026" },
  }), history);
  assert.equal(history.statusCode, 200, JSON.stringify(history.body));
  assert.equal(history.body.data.length, 1);
  assert.equal(history.body.data[0].fromDate, "2026-07-14");

  const ownHistory = makeRes();
  await controller.getMyLeaveHistory(makeReq(teacher, { query: { year: "2026" } }), ownHistory);
  assert.equal(ownHistory.statusCode, 200, JSON.stringify(ownHistory.body));
  assert.equal(ownHistory.body.data.length, 1);
  assert.equal(String(ownHistory.body.data[0].employeeId), String(teacher._id));
});

test("employee list is isolated to the active organization and branch", async () => {
  await setupBranchCalendar();
  const inBranch = await makeUser();
  await makeUser({ branch: otherBranchId });
  await makeUser({ organization: otherOrganizationId, branch: otherBranchId });
  const response = makeRes();
  await controller.getTodayAttendance(makeReq(inBranch, { query: { date: "2026-06-10" } }), response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.data.map((employee) => employee._id), [String(inBranch._id)]);
});

test("My HR uses a validated 1-based month and attendance exports use shared labels", async () => {
  await setupBranchCalendar();
  const teacher = await makeUser();
  await SchoolSettings.updateOne(
    { organizationId, branchId, key: "school" },
    { $set: { weeklyOffs: { weekdays: [0], nthWeekdays: [] } } },
  );
  await StaffAttendance.create({
    organizationId,
    branchId,
    academicYearId,
    date: "2026-06-03",
    employeeType: "teacher",
    employeeId: teacher._id,
    status: "half_day",
  });
  await CalendarEvent.create({
    organizationId,
    branchId,
    academicYearId,
    title: "Founders Day",
    type: "holiday",
    startDate: "2026-06-05",
    endDate: "2026-06-05",
    isHoliday: true,
    createdBy: teacher._id,
  });

  const myHr = makeRes();
  await controller.getMyHr(makeReq(teacher, { query: { month: "6", year: "2026" } }), myHr);
  assert.equal(myHr.statusCode, 200, JSON.stringify(myHr.body));
  assert.deepEqual(myHr.body.data.attendanceMonth, { month: 6, year: 2026 });
  const days = new Map(myHr.body.data.calendarDays.map((day) => [day.date, day]));
  assert.equal(days.get("2026-06-03").status, "half_day");
  assert.equal(days.get("2026-06-05").dayOff.title, "Founders Day");
  assert.equal(days.get("2026-06-07").status, "weekly_off");

  const csv = makeRes();
  await controller.exportAttendanceCsv(makeReq(teacher, { query: { month: "2026-06" } }), csv);
  assert.match(csv.body, /"Half day"/);
  assert.equal(formatAttendanceStatus("on_leave"), "On leave");

  const invalidMonth = makeRes();
  await controller.getMyHr(makeReq(teacher, { query: { month: "13", year: "2026" } }), invalidMonth);
  assert.equal(invalidMonth.statusCode, 400);
});

test("parents cannot download employee leave attachments", async () => {
  const teacher = await makeUser();
  const attachmentId = new mongoose.Types.ObjectId();
  const leaveType = await LeaveType.create({
    organizationId,
    branchId,
    name: "Medical",
    applicableTo: ["teacher"],
  });
  const request = await LeaveRequest.create({
    _id: new mongoose.Types.ObjectId(),
    organizationId,
    branchId,
    academicYearId,
    employeeType: "teacher",
    employeeId: teacher._id,
    leaveTypeId: leaveType._id,
    fromDate: "2026-06-01",
    toDate: "2026-06-01",
    days: 1,
    reason: "Medical appointment",
    attachment: String(attachmentId),
    requestedBy: teacher._id,
  });
  await LeaveAttachment.create({
    _id: attachmentId,
    organizationId,
    branchId,
    requestId: request._id,
    originalName: "medical.pdf",
    mimeType: "application/pdf",
    content: Buffer.from("private"),
  });
  const parent = await makeUser({ role: "parent" });
  const response = makeRes();
  await controller.getLeaveAttachment(makeReq(parent, { params: { id: String(request._id) } }), response);
  assert.equal(response.statusCode, 403);
});
