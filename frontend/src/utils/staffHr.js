const staffHrStatusLabels = {
  present: "Present",
  absent: "Absent",
  late: "Late",
  half_day: "Half day",
  on_leave: "On leave",
  holiday: "Holiday",
  weekly_off: "Weekly off",
  not_marked: "Not marked",
};

export const formatStaffHrStatus = (status) => {
  if (!status || status === "not_marked") return staffHrStatusLabels.not_marked;
  if (staffHrStatusLabels[status]) return staffHrStatusLabels[status];
  return String(status).replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
};
