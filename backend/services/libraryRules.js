const DAY_MS = 24 * 60 * 60 * 1000;

const dateText = (value) => {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new TypeError("A valid library date is required");
  return parsed.toISOString().slice(0, 10);
};

const calculateOverdueFine = ({
  dueAt,
  returnedAt = new Date(),
  finePerDayPaise = 0,
  graceDays = 0,
  maxFinePerBookPaise = 0,
  skippedDates = [],
}) => {
  const dueDate = dateText(dueAt);
  const returnDate = dateText(returnedAt);
  const [dueYear, dueMonth, dueDay] = dueDate.split("-").map(Number);
  const [returnYear, returnMonth, returnDay] = returnDate.split("-").map(Number);
  const lateDays = Math.max(0, (Date.UTC(returnYear, returnMonth - 1, returnDay) -
    Date.UTC(dueYear, dueMonth - 1, dueDay)) / DAY_MS);
  const skipped = new Set(skippedDates);
  let chargeableDays = 0;
  for (let offset = 1; offset <= lateDays; offset += 1) {
    const date = new Date(Date.UTC(dueYear, dueMonth - 1, dueDay + offset)).toISOString().slice(0, 10);
    if (!skipped.has(date)) chargeableDays += 1;
  }
  const fineDays = Math.max(0, chargeableDays - Math.max(0, Math.trunc(Number(graceDays) || 0)));
  const dailyPaise = Math.max(0, Math.trunc(Number(finePerDayPaise) || 0));
  const uncappedPaise = fineDays * dailyPaise;
  const capPaise = Math.max(0, Math.trunc(Number(maxFinePerBookPaise) || 0));
  return {
    lateDays,
    skippedDays: lateDays - chargeableDays,
    fineDays,
    amountPaise: capPaise > 0 ? Math.min(uncappedPaise, capPaise) : uncappedPaise,
  };
};

const formatAccessionNumber = (prefix, sequence, padding = 6) => {
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new TypeError("Accession sequence must be a positive integer");
  const width = Math.min(12, Math.max(1, Math.trunc(Number(padding) || 6)));
  const normalizedPrefix = String(prefix || "LIB").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
  if (!normalizedPrefix) throw new TypeError("Accession prefix must contain letters or numbers");
  return `${normalizedPrefix}${String(sequence).padStart(width, "0")}`;
};

const activeLoanForTitle = (activeLoans, bookId) => activeLoans.find((loan) =>
  String(loan.bookId?._id || loan.bookId || "") === String(bookId?._id || bookId || ""),
);

const editableCopyStatuses = ["available", "damaged", "withdrawn", "lost"];
const validateCopyStatusChange = (currentStatus, nextStatus) => {
  if (nextStatus === undefined) return;
  if (!editableCopyStatuses.includes(nextStatus)) {
    throw new TypeError("Choose an allowed copy status");
  }
  if (["issued", "reserved"].includes(currentStatus)) {
    throw new TypeError("Issued or reserved copies cannot have their status changed manually");
  }
};

module.exports = {
  calculateOverdueFine,
  activeLoanForTitle,
  editableCopyStatuses,
  formatAccessionNumber,
  validateCopyStatusChange,
};
