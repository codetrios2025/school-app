const CalendarEvent = require("../models/CalendarEvent");
const SchoolSettings = require("../models/SchoolSettings");
const { withTenantContext } = require("../plugins/tenantScope");

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const toDateText = (date) => {
  if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
};

const branchScope = (branchId) => ({
  branchId: branchId ? { $in: [branchId, null] } : null,
});

const getTenantCalendarEvents = async ({
  organizationId,
  branchId,
  academicYearId,
  fromDate,
  toDate,
  status = "scheduled",
  isHoliday,
}) => withTenantContext(null, async () => CalendarEvent.find({
  organizationId,
  ...branchScope(branchId),
  academicYearId,
  status,
  ...(isHoliday === undefined ? {} : { isHoliday }),
  ...(fromDate || toDate ? {
    startDate: { ...(toDate ? { $lte: toDate } : {}) },
    endDate: { ...(fromDate ? { $gte: fromDate } : {}) },
  } : {}),
}).sort({ startDate: 1, title: 1 }).lean());

const getWeeklyOffs = async ({ organizationId, branchId }) =>
  withTenantContext(null, async () => {
    const settings = await SchoolSettings.findOne({
      organizationId,
      branchId: branchId || null,
      key: "school",
    }).select("weeklyOffs").lean();
    return {
      weekdays: settings?.weeklyOffs?.weekdays || [],
      nthWeekdays: settings?.weeklyOffs?.nthWeekdays || [],
    };
  });

const isWeeklyOff = (date, weeklyOffs = {}) => {
  const dateText = toDateText(date);
  if (!dateText) return false;
  const parsed = new Date(`${dateText}T00:00:00.000Z`);
  const weekday = parsed.getUTCDay();
  if ((weeklyOffs.weekdays || []).includes(weekday)) return true;
  const occurrence = Math.floor((parsed.getUTCDate() - 1) / 7) + 1;
  return (weeklyOffs.nthWeekdays || []).some((item) =>
    item.weekday === weekday && item.occurrence === occurrence);
};

const eventAppliesToClass = (event, classId) =>
  !classId || !event.classIds?.length ||
  event.classIds.some((id) => String(id) === String(classId));

const getDayOff = async ({
  organizationId,
  branchId,
  academicYearId,
  date,
  classId,
  includeEvents = true,
}) => {
  const dateText = toDateText(date);
  const [weeklyOffs, holidays] = await Promise.all([
    getWeeklyOffs({ organizationId, branchId }),
    includeEvents
      ? getTenantCalendarEvents({
          organizationId,
          branchId,
          academicYearId,
          fromDate: dateText,
          toDate: dateText,
          isHoliday: true,
        })
      : [],
  ]);
  const holiday = holidays.find((event) => eventAppliesToClass(event, classId));
  const weeklyOff = isWeeklyOff(dateText, weeklyOffs);
  if (!holiday && !weeklyOff) return null;
  return {
    isHoliday: Boolean(holiday),
    isWeeklyOff: weeklyOff,
    title: holiday?.title || `${DAY_NAMES[new Date(`${dateText}T00:00:00.000Z`).getUTCDay()]} weekly off`,
    event: holiday || null,
    weeklyOffs,
  };
};

const getDaysOff = async ({
  organizationId,
  branchId,
  academicYearId,
  fromDate,
  toDate,
  classId,
  includeEvents = true,
}) => {
  const start = toDateText(fromDate);
  const end = toDateText(toDate);
  const [weeklyOffs, holidays] = await Promise.all([
    getWeeklyOffs({ organizationId, branchId }),
    includeEvents
      ? getTenantCalendarEvents({
          organizationId,
          branchId,
          academicYearId,
          fromDate: start,
          toDate: end,
          isHoliday: true,
        })
      : [],
  ]);
  const daysOff = new Map();
  const cursor = new Date(`${start}T00:00:00.000Z`);
  const last = new Date(`${end}T00:00:00.000Z`);
  while (cursor <= last) {
    const date = cursor.toISOString().slice(0, 10);
    const event = holidays.find((item) =>
      item.startDate <= date && item.endDate >= date && eventAppliesToClass(item, classId));
    const weeklyOff = isWeeklyOff(date, weeklyOffs);
    if (event || weeklyOff) {
      daysOff.set(date, {
        isHoliday: Boolean(event),
        isWeeklyOff: weeklyOff,
        title: event?.title || `${DAY_NAMES[cursor.getUTCDay()]} weekly off`,
      });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return daysOff;
};

module.exports = {
  DAY_NAMES,
  eventAppliesToClass,
  getDayOff,
  getDaysOff,
  getTenantCalendarEvents,
  getWeeklyOffs,
  isWeeklyOff,
  toDateText,
};
