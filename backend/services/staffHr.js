const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_LEAVE_TYPE_NAMES = [
  "Casual",
  "Sick",
  "Earned",
  "Maternity",
  "Paternity",
  "Unpaid",
  "Other",
];
const ATTENDANCE_STATUS_LABELS = {
  present: "Present",
  absent: "Absent",
  late: "Late",
  half_day: "Half day",
  on_leave: "On leave",
  holiday: "Holiday",
  weekly_off: "Weekly off",
  not_marked: "Not marked",
  not_joined: "Not joined",
  left: "Left school/organization",
};

const parseDateKey = (value) => {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? null
    : date;
};

const dateRange = (fromDate, toDate) => {
  const start = parseDateKey(fromDate);
  const end = parseDateKey(toDate);
  if (!start || !end || start > end) {
    throw Object.assign(new Error("Enter a valid date range"), { status: 400 });
  }
  const dates = [];
  for (const cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    dates.push(cursor.toISOString().slice(0, 10));
  }
  return dates;
};

const calculateLeaveDays = ({ fromDate, toDate, halfDay = false, daysOff = new Map() }) => {
  const workdays = dateRange(fromDate, toDate).filter((date) => !daysOff.has(date));
  if (halfDay) {
    if (fromDate !== toDate || workdays.length !== 1) {
      throw Object.assign(new Error("A half-day request must be for one working day"), { status: 400 });
    }
    return 0.5;
  }
  if (!workdays.length) {
    throw Object.assign(new Error("The selected dates contain no working days"), { status: 400 });
  }
  return workdays.length;
};

const dateKeyInTimezone = (date, timezone = "Asia/Kolkata") => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const localMinutes = (date, timezone = "Asia/Kolkata") => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return Number(values.hour) * 60 + Number(values.minute);
};

const suggestAttendanceStatus = (checkIn, settings = {}) => {
  const shift = String(settings.shiftStartTime || "09:00").split(":").map(Number);
  const shiftStart = shift[0] * 60 + shift[1];
  return localMinutes(checkIn, settings.timezone) >
    shiftStart + (Number(settings.graceMinutes) || 0)
    ? "late"
    : "present";
};
const formatAttendanceStatus = (status) => ATTENDANCE_STATUS_LABELS[status] ||
  String(status || "not_marked").replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < String(text || "").length; index += 1) {
    const character = text[index];
    if (character === '"' && quoted && text[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(value.trim());
      value = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value.trim());
      value = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else {
      value += character;
    }
  }
  if (quoted) throw Object.assign(new Error("CSV contains an unclosed quoted field"), { status: 400 });
  row.push(value.trim());
  if (row.some(Boolean)) rows.push(row);
  if (!rows.length) return [];
  const headers = rows.shift().map((header) => header.toLowerCase());
  return rows.map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] || ""])));
};

module.exports = {
  DEFAULT_LEAVE_TYPE_NAMES,
  calculateLeaveDays,
  dateKeyInTimezone,
  dateRange,
  formatAttendanceStatus,
  parseCsv,
  parseDateKey,
  suggestAttendanceStatus,
};
