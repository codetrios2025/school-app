const mongoose = require("mongoose");
const CalendarEvent = require("../models/CalendarEvent");
const Class = require("../models/Class");
const ClassSubject = require("../models/ClassSubject");
const SchoolSettings = require("../models/SchoolSettings");
const User = require("../models/User");
const { getPortalChildren } = require("../services/portalAccess");
const { getTeacherScope } = require("../services/teacherScope");
const { queueAutomaticAlert } = require("../services/communication");
const {
  getDayOff,
  getTenantCalendarEvents,
  getWeeklyOffs,
} = require("../services/calendarEvents");
const { withTenantContext } = require("../plugins/tenantScope");
const {
  createUserNotifications,
  getClassPortalRecipientIds,
} = require("../services/userNotifications");

const EVENT_TYPES = ["holiday", "exam", "event", "meeting", "ptm", "sports", "other"];
const AUDIENCES = ["all", "teachers", "students_parents", "selected_classes"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MANAGER_ROLES = new Set(["Super Admin", "Org Admin", "Admin", "Branch Admin", "Principal"]);
const idOf = (value) => String(value?._id || value || "");
const isValidDate = (value) => {
  if (!ISO_DATE.test(String(value || ""))) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const tenant = (req) => ({
  organizationId: req.user.organizationId,
  branchId: req.user.branchId || null,
  academicYearId: req.academicYear._id,
});
const sendError = (res, error, fallback = "Unable to load events") =>
  res.status(error.status || (error.name === "ValidationError" ? 400 : 500)).json({
    success: false,
    message: error.status || error.name === "ValidationError" ? error.message : fallback,
  });
const userIsManager = (user) =>
  MANAGER_ROLES.has(user.roleName) || (user.role === "admin" && !user.roleName);
const normalizedRole = (user) => String(user.roleName || user.role || "").toLowerCase();
const assertManager = (req) => {
  if (!userIsManager(req.user)) {
    throw Object.assign(new Error("Events are read-only for teachers and portal users"), { status: 403 });
  }
};

const classesForAudience = async (req) => {
  if (req.user.role === "teacher") {
    const scope = await getTeacherScope(req.user, req.academicYear?._id);
    return [...new Set([
      ...scope.classTeacherOf.map((item) => idOf(item._id)),
      ...scope.teachingMap.map((item) => idOf(item.classId)),
    ])];
  }
  if (["student", "parent"].includes(req.user.role)) {
    const children = await getPortalChildren(req);
    return [...new Set(children.map(({ enrollment }) => idOf(enrollment.classId)))];
  }
  return null;
};

const eventVisibleToUser = (event, role, allowedClassIds, userId) => {
  if (["admin", "org admin", "branch admin", "principal", "super admin", "accountant"].includes(role)) return true;
  if (role === "teacher") {
    if (event.staffOnly && !event.staffUserIds.some((id) => idOf(id) === String(userId))) return false;
    return event.audience === "all" ||
      event.audience === "teachers" ||
      (event.audience === "selected_classes" &&
        event.classIds.some((id) => allowedClassIds.has(idOf(id))));
  }
  if (role === "student" || role === "parent") {
    return event.audience === "all" ||
      event.audience === "students_parents" ||
      (event.audience === "selected_classes" &&
        event.classIds.some((id) => allowedClassIds.has(idOf(id))));
  }
  return false;
};

const visibleEventsForRequest = async (req, {
  fromDate,
  toDate,
  status = "scheduled",
  type,
  classId,
}) => {
  const events = await getTenantCalendarEvents({
    ...tenant(req),
    fromDate,
    toDate,
    status,
  });
  const allowedClassIds = new Set(await classesForAudience(req) || []);
  return events
    .filter((event) => eventVisibleToUser(event, normalizedRole(req.user), allowedClassIds, req.user.id))
    .filter((event) => !type || event.type === type)
    .filter((event) => !classId || !event.classIds.length ||
      event.classIds.some((id) => String(id) === String(classId)));
};

const assertClassesInTenant = async (req, classIds, eventBranchId) => {
  if (!classIds.length) return;
  const classes = await withTenantContext(null, async () => await Class.find({
    _id: { $in: classIds },
    organizationId: req.user.organizationId,
    ...(eventBranchId ? { branchId: eventBranchId } : {}),
  }).select("_id").lean());
  if (classes.length !== new Set(classIds.map(String)).size) {
    throw Object.assign(new Error("One or more selected classes are outside this organization or branch"), { status: 400 });
  }
  if (req.user.role === "teacher") {
    const allowed = new Set(await classesForAudience(req));
    if (classIds.some((id) => !allowed.has(String(id)))) {
      throw Object.assign(new Error("You can only view events for your own classes"), { status: 403 });
    }
  }
};

const normalizeEvent = async (req, body, branchId) => {
  const title = String(body.title || "").trim();
  if (title.length < 2 || title.length > 160) {
    throw Object.assign(new Error("Event title must be between 2 and 160 characters"), { status: 400 });
  }
  if (!EVENT_TYPES.includes(body.type)) {
    throw Object.assign(new Error("Choose a supported event type"), { status: 400 });
  }
  if (!isValidDate(body.startDate) || !isValidDate(body.endDate) || body.endDate < body.startDate) {
    throw Object.assign(new Error("Enter a valid start and end date"), { status: 400 });
  }
  const start = new Date(`${body.startDate}T00:00:00.000Z`);
  const end = new Date(`${body.endDate}T23:59:59.999Z`);
  if (req.academicYear && (start < req.academicYear.startDate || end > req.academicYear.endDate)) {
    throw Object.assign(new Error("Event dates must fall within the selected academic year"), { status: 400 });
  }
  const allDay = body.allDay !== false && body.allDay !== "false";
  if (!allDay && (
    !TIME.test(String(body.startTime || "")) ||
    !TIME.test(String(body.endTime || "")) ||
    body.endTime <= body.startTime
  )) {
    throw Object.assign(new Error("Enter a valid start and end time"), { status: 400 });
  }
  const audience = body.audience || "all";
  if (!AUDIENCES.includes(audience)) {
    throw Object.assign(new Error("Choose a supported audience"), { status: 400 });
  }
  const classIds = [...new Set((body.classIds || []).map(String))];
  if (classIds.some((id) => !mongoose.Types.ObjectId.isValid(id)) ||
      (audience === "selected_classes" && !classIds.length)) {
    throw Object.assign(new Error("Select at least one valid class for this audience"), { status: 400 });
  }
  await assertClassesInTenant(req, classIds, branchId);
  const color = String(body.color || "#2563eb");
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
    throw Object.assign(new Error("Choose a valid event color"), { status: 400 });
  }
  return {
    organizationId: req.user.organizationId,
    branchId,
    academicYearId: req.academicYear._id,
    title,
    description: String(body.description || "").trim().slice(0, 4000),
    type: body.type,
    startDate: body.startDate,
    endDate: body.endDate,
    allDay,
    startTime: !allDay ? body.startTime : "",
    endTime: !allDay ? body.endTime : "",
    audience,
    classIds,
    color,
    isHoliday: body.type === "holiday" || body.isHoliday === true || body.isHoliday === "true",
    location: String(body.location || "").trim().slice(0, 200),
    createdBy: req.user.id,
    status: body.status === "cancelled" ? "cancelled" : "scheduled",
  };
};

const recipientsForEvent = async (event) => withTenantContext(null, async () => {
  const supportedRoles = event.audience === "teachers"
    ? ["teacher"]
    : event.audience === "students_parents"
      ? ["student", "parent"]
      : null;
  if (event.audience === "all" || supportedRoles) {
    const filter = {
      organizationId: event.organizationId,
      status: { $in: ["active", "invited"] },
      ...(supportedRoles ? { role: { $in: supportedRoles } } : {}),
      ...(event.branchId ? {
        $or: [
          { branchId: event.branchId },
          { branchIds: event.branchId },
          { branchId: null },
        ],
      } : {}),
    };
    const users = await User.find(filter).select("_id role name email phone").lean();
    return users.map((user) => ({
      id: idOf(user._id),
      userId: user._id,
      role: user.role,
      name: user.name,
      email: user.email,
      phone: user.phone,
    }));
  }

  const classes = await Class.find({
    _id: { $in: event.classIds },
    organizationId: event.organizationId,
    ...(event.branchId ? { branchId: event.branchId } : {}),
  }).select("_id branchId").lean();
  const recipients = new Set();
  for (const schoolClass of classes) {
    const classBranchId = schoolClass.branchId || event.branchId;
    const portalIds = await getClassPortalRecipientIds({
      organizationId: event.organizationId,
      branchId: classBranchId,
      academicYearId: event.academicYearId,
      classId: schoolClass._id,
    });
    portalIds.forEach((id) => recipients.add(String(id)));
    const mappings = await ClassSubject.find({
      organizationId: event.organizationId,
      branchId: classBranchId || null,
      academicYearId: event.academicYearId,
      classId: schoolClass._id,
    }).select("teacherId").lean();
    mappings.forEach((mapping) => recipients.add(String(mapping.teacherId)));
  }
  const users = await User.find({ _id: { $in: [...recipients] } })
    .select("_id role name email phone")
    .lean();
  return users.map((user) => ({
    id: idOf(user._id),
    userId: user._id,
    role: user.role,
    name: user.name,
    email: user.email,
    phone: user.phone,
  }));
});

const notifyAudience = async (req, event) => {
  const recipients = await recipientsForEvent(event);
  const groups = new Map();
  recipients.forEach(({ id, role }) => {
    const key = ["parent", "student"].includes(role) ? "/portal/events" : "/events";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
  });
  for (const [link, recipientIds] of groups) {
    await createUserNotifications({
      recipientIds,
      category: "announcement",
      title: event.isHoliday ? "New school holiday" : "New school event",
      message: `${event.title} · ${event.startDate}${event.endDate !== event.startDate ? ` to ${event.endDate}` : ""}`,
      link,
      organizationId: event.organizationId,
      branchId: event.branchId,
      io: req.app?.get("io"),
    });
  }
  await queueAutomaticAlert({
    organizationId: event.organizationId,
    branchId: event.branchId,
    academicYearId: event.academicYearId,
    key: "holiday_notice",
    alertKey: `calendar-event:${event._id}`,
    recipients,
    title: event.isHoliday ? "New holiday or school notice" : "New school event",
    variables: {
      schoolName: event.title,
      date: event.startDate === event.endDate
        ? event.startDate
        : `${event.startDate} to ${event.endDate}`,
    },
    externalOnly: true,
    io: req.app?.get("io"),
  });
};

const findEditableEvent = async (req, eventId) => {
  const found = await withTenantContext(null, async () => await CalendarEvent.findOne({
    _id: eventId,
    organizationId: req.user.organizationId,
    branchId: { $in: [req.user.branchId || null, null] },
    academicYearId: req.academicYear._id,
  }).lean());
  if (!found) return null;
  if (found.branchId == null && req.user.roleName !== "Org Admin") {
    throw Object.assign(new Error("Only an organization administrator can change an all-branches event"), { status: 403 });
  }
  return found;
};

exports.listEvents = async (req, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const fromDate = req.query.from || `${today.slice(0, 7)}-01`;
    const monthEnd = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)
      .toISOString().slice(0, 10);
    const toDate = req.query.to || monthEnd;
    if (!isValidDate(fromDate) || !isValidDate(toDate) || toDate < fromDate) {
      return res.status(400).json({ success: false, message: "Choose a valid calendar date range" });
    }
    if (req.query.classId && !mongoose.Types.ObjectId.isValid(req.query.classId)) {
      return res.status(400).json({ success: false, message: "Select a valid class" });
    }
    const data = await visibleEventsForRequest(req, {
      fromDate,
      toDate,
      status: req.query.status === "cancelled" ? "cancelled" : "scheduled",
      type: req.query.type,
      classId: req.query.classId,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.listUpcomingEvents = async (req, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const toDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const data = await visibleEventsForRequest(req, { fromDate: today, toDate });
    return res.json({
      success: true,
      data: data.slice(0, Math.min(20, Math.max(1, Number(req.query.limit) || 5))),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.listEventClasses = async (req, res) => {
  try {
    let classes;
    if (req.user.role === "teacher") {
      const scope = await getTeacherScope(req.user, req.academicYear?._id);
      const byId = new Map();
      scope.classTeacherOf.forEach((item) => byId.set(idOf(item._id), item));
      scope.teachingMap.forEach(({ classId }) => classId && byId.set(idOf(classId), classId));
      classes = [...byId.values()];
    } else if (["student", "parent"].includes(req.user.role)) {
      const allowedIds = await classesForAudience(req);
      classes = await Class.find({ _id: { $in: allowedIds } })
        .select("className section")
        .sort({ className: 1, section: 1 })
        .lean();
    } else {
      classes = await Class.find().select("className section").sort({ className: 1, section: 1 }).lean();
    }
    return res.json({
      success: true,
      data: classes.map((item) => ({
        _id: item._id,
        className: item.className,
        section: item.section,
      })),
    });
  } catch (error) {
    return sendError(res, error, "Unable to load classes");
  }
};

exports.getAvailability = async (req, res) => {
  try {
    const { date, classId } = req.query;
    if (!isValidDate(date) || (classId && !mongoose.Types.ObjectId.isValid(classId))) {
      return res.status(400).json({ success: false, message: "Choose a valid date and class" });
    }
    const availability = await getDayOff({
      ...tenant(req),
      date,
      classId,
      includeEvents: req.user.moduleAvailability?.events === true,
    });
    return res.json({ success: true, data: availability });
  } catch (error) {
    return sendError(res, error, "Unable to check the school calendar");
  }
};

exports.getWeeklyOffs = async (req, res) => {
  try {
    const data = await getWeeklyOffs({
      organizationId: req.user.organizationId,
      branchId: req.user.branchId,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load weekly off settings");
  }
};

exports.updateWeeklyOffs = async (req, res) => {
  try {
    assertManager(req);
    if (!Array.isArray(req.body.weekdays || [])) {
      return res.status(400).json({ success: false, message: "Choose valid weekly off days" });
    }
    const weekdays = [...new Set((req.body.weekdays || []).map(Number))];
    const nthWeekdays = req.body.nthWeekdays || [];
    if (weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6) ||
        !Array.isArray(req.body.weekdays || []) ||
        !Array.isArray(nthWeekdays) ||
        nthWeekdays.some((item) => !Number.isInteger(Number(item.weekday)) ||
          Number(item.weekday) < 0 || Number(item.weekday) > 6 ||
          !Number.isInteger(Number(item.occurrence)) ||
          Number(item.occurrence) < 1 || Number(item.occurrence) > 5)) {
      return res.status(400).json({ success: false, message: "Choose valid weekly off days and occurrences" });
    }
    const identity = {
      organizationId: req.user.organizationId,
      branchId: req.user.branchId || null,
      key: "school",
    };
    const weeklyOffs = {
      weekdays,
      nthWeekdays: [...new Map(nthWeekdays.map((item) => [
        `${Number(item.weekday)}:${Number(item.occurrence)}`,
        { weekday: Number(item.weekday), occurrence: Number(item.occurrence) },
      ])).values()],
    };
    await withTenantContext(null, async () => await SchoolSettings.findOneAndUpdate(
      identity,
      { $set: { weeklyOffs }, $setOnInsert: { ...identity, schoolName: "School" } },
      { upsert: true, returnDocument: "after", runValidators: true, setDefaultsOnInsert: true },
    ));
    return res.json({ success: true, data: weeklyOffs });
  } catch (error) {
    return sendError(res, error, "Unable to save weekly off settings");
  }
};

exports.createEvent = async (req, res) => {
  try {
    assertManager(req);
    const applyAllBranches = req.body.applyToAllBranches === true &&
      req.user.roleName === "Org Admin";
    const branchId = applyAllBranches ? null : req.user.branchId || null;
    const data = await normalizeEvent(req, req.body, branchId);
    const event = await withTenantContext(null, async () => await CalendarEvent.create(data));
    try {
      await notifyAudience(req, event);
    } catch (notificationError) {
      console.error("Calendar event saved but its audience notification failed:", notificationError.stack || notificationError);
    }
    return res.status(201).json({ success: true, data: event });
  } catch (error) {
    return sendError(res, error, "Unable to create event");
  }
};

exports.importEvents = async (req, res) => {
  try {
    assertManager(req);
    if (!Array.isArray(req.body.events) || req.body.events.length < 1 || req.body.events.length > 200) {
      return res.status(400).json({ success: false, message: "Import between 1 and 200 holiday rows" });
    }
    const imported = [];
    for (const row of req.body.events) {
      const data = await normalizeEvent(req, {
        ...row,
        type: "holiday",
        isHoliday: true,
        allDay: true,
        audience: row.audience || "all",
      }, req.user.branchId || null);
      imported.push(data);
    }
    const events = await withTenantContext(null, async () =>
      CalendarEvent.insertMany(imported, { ordered: true }));
    for (const event of events) {
      try {
        await notifyAudience(req, event);
      } catch (notificationError) {
        console.error("Imported calendar event notification failed:", notificationError.stack || notificationError);
      }
    }
    return res.status(201).json({ success: true, data: events });
  } catch (error) {
    return sendError(res, error, "Unable to import holidays");
  }
};

exports.updateEvent = async (req, res) => {
  try {
    assertManager(req);
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid event ID" });
    }
    const current = await findEditableEvent(req, req.params.id);
    if (!current) return res.status(404).json({ success: false, message: "Event not found" });
    const branchId = current.branchId || (
      req.user.roleName === "Org Admin" ? null : req.user.branchId || null
    );
    const data = await normalizeEvent(req, req.body, branchId);
    delete data.organizationId;
    delete data.branchId;
    delete data.academicYearId;
    delete data.createdBy;
    const event = await withTenantContext(null, async () => await CalendarEvent.findOneAndUpdate(
      { _id: current._id, organizationId: req.user.organizationId, branchId: current.branchId || null },
      { $set: data },
      { returnDocument: "after", runValidators: true },
    ).lean());
    if (!event) return res.status(404).json({ success: false, message: "Event not found" });
    return res.json({ success: true, data: event });
  } catch (error) {
    return sendError(res, error, "Unable to update event");
  }
};

exports.cancelEvent = async (req, res) => {
  try {
    assertManager(req);
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid event ID" });
    }
    const current = await findEditableEvent(req, req.params.id);
    if (!current) return res.status(404).json({ success: false, message: "Event not found" });
    const event = await withTenantContext(null, async () => await CalendarEvent.findOneAndUpdate(
      { _id: current._id, organizationId: req.user.organizationId, branchId: current.branchId || null },
      { $set: { status: "cancelled" } },
      { returnDocument: "after" },
    ).lean());
    return res.json({ success: true, data: event });
  } catch (error) {
    return sendError(res, error, "Unable to cancel event");
  }
};

exports.deleteEvent = async (req, res) => {
  try {
    assertManager(req);
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid event ID" });
    }
    const current = await findEditableEvent(req, req.params.id);
    if (!current) return res.status(404).json({ success: false, message: "Event not found" });
    await withTenantContext(null, async () => await CalendarEvent.deleteOne({
      _id: current._id,
      organizationId: req.user.organizationId,
      branchId: current.branchId || null,
    }));
    return res.json({ success: true });
  } catch (error) {
    return sendError(res, error, "Unable to delete event");
  }
};
