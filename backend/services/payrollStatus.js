const STATUS_LABELS = {
  active: "Active",
  approved: "Approved",
  calculated: "Calculated",
  cancelled: "Cancelled",
  closed: "Closed",
  draft: "Draft",
  inactive: "Inactive",
  left: "Left",
  left_before_month: "Left before the month",
  left_before_the_month: "Left before the month",
  not_started: "Not started",
  paid: "Paid",
  structure_missing: "Structure missing",
  unpaid: "Unpaid",
};

const formatPayrollStatus = (status) => {
  const key = String(status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return STATUS_LABELS[key] || key.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
};

module.exports = { formatPayrollStatus };
