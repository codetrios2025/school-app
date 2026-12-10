const labels = {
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

export const formatPayrollStatus = (status) => {
  const key = String(status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return labels[key] || key.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
};
