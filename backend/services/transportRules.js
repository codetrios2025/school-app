const shiftConflicts = (left, right) =>
  left === "both" || right === "both" || left === right;

const assignmentDateRangesOverlap = (left, right) =>
  new Date(left.startDate).getTime() <= new Date(right.endDate || "9999-12-31").getTime()
  && new Date(right.startDate).getTime() <= new Date(left.endDate || "9999-12-31").getTime();

const isTransportDocumentExpired = (expiry, now = new Date()) =>
  Boolean(expiry && new Date(expiry).setHours(23, 59, 59, 999) < now.getTime());

const transportFeePeriods = ({ startDate, endDate, frequency = "monthly", amount, prorate = true }) => {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    throw new TypeError("Transport fee dates are invalid");
  }
  const step = frequency === "quarterly" ? 3 : frequency === "yearly" ? 12 : 1;
  const periods = [];
  let cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (cursor <= end) {
    const periodEnd = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + step, 0));
    const effectiveStart = periods.length === 0 && start > cursor ? start : cursor;
    const effectiveEnd = periodEnd > end ? end : periodEnd;
    const totalDays = Math.floor((periodEnd.getTime() - cursor.getTime()) / 86400000) + 1;
    const activeDays = Math.floor((effectiveEnd.getTime() - effectiveStart.getTime()) / 86400000) + 1;
    const shouldProrate = prorate && (effectiveStart > cursor || effectiveEnd < periodEnd);
    const periodAmount = shouldProrate
      ? Math.round(Number(amount) * activeDays / totalDays * 100) / 100
      : Math.round(Number(amount) * 100) / 100;
    periods.push({
      key: `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`,
      dueDate: new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1)),
      amount: periodAmount,
      effectiveStart,
      effectiveEnd,
    });
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + step, 1));
  }
  return periods;
};

const assertCapacity = ({ currentCount, capacity, override = false, reason = "" }) => {
  if (currentCount < capacity) return;
  if (override && String(reason).trim().length >= 5) return;
  const error = new Error(
    override
      ? "A capacity override requires a reason of at least 5 characters"
      : `Vehicle capacity reached (${capacity} seats). A Branch Admin override with a reason is required.`,
  );
  error.status = 409;
  error.code = "TRANSPORT_CAPACITY";
  throw error;
};

module.exports = {
  assignmentDateRangesOverlap,
  assertCapacity,
  isTransportDocumentExpired,
  shiftConflicts,
  transportFeePeriods,
};
