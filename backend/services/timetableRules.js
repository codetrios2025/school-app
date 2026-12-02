const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_LABELS = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
};

const validatePeriods = (periods) => {
  if (!Array.isArray(periods) || periods.length < 1 || periods.length > 20) {
    throw Object.assign(new Error("Add between 1 and 20 periods"), { status: 400 });
  }
  const ordered = [...periods].sort((left, right) => Number(left.order) - Number(right.order));
  const seenOrders = new Set();
  for (let index = 0; index < ordered.length; index += 1) {
    const period = ordered[index];
    if (!Number.isInteger(Number(period.order)) || Number(period.order) < 1 || seenOrders.has(Number(period.order))) {
      throw Object.assign(new Error("Period order values must be unique positive numbers"), { status: 400 });
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(period.startTime) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(period.endTime) ||
        period.startTime >= period.endTime) {
      throw Object.assign(new Error(`Period ${period.order} needs valid times with the end after the start`), { status: 400 });
    }
    if (index && period.startTime < ordered[index - 1].endTime) {
      throw Object.assign(new Error(`Period ${period.order} overlaps the previous period`), { status: 400 });
    }
    seenOrders.add(Number(period.order));
  }
  return ordered;
};

const dayFromDate = (dateString) => {
  const date = new Date(`${dateString}T12:00:00.000Z`);
  const day = DAYS[date.getUTCDay() - 1];
  if (!day) throw Object.assign(new Error("Substitutions are only available Monday through Saturday"), { status: 400 });
  return day;
};

module.exports = { DAYS, DAY_LABELS, dayFromDate, validatePeriods };
