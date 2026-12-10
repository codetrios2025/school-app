const staffHrStatusLabels = {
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

export const formatStaffHrStatus = (status) => {
  if (!status || status === "not_marked") return staffHrStatusLabels.not_marked;
  if (staffHrStatusLabels[status]) return staffHrStatusLabels[status];
  return String(status).replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
};

export const formatStaffRecordStatus = (employee, today = new Date().toISOString().slice(0, 10)) => {
  const lastWorkingDay = String(employee?.leavingDate || "").slice(0, 10);
  if (lastWorkingDay && lastWorkingDay < today) return "Left";
  const status = String(employee?.status || "inactive");
  return status.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
};
