const dateKey = (value) => {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
};

const isWithinEmployment = (employee, date) => {
  const key = dateKey(date);
  if (!key) return false;
  const joiningDate = dateKey(employee?.joiningDate || employee?.teacherProfile?.joiningDate);
  const leavingDate = dateKey(employee?.leavingDate || employee?.teacherProfile?.leavingDate);
  return (!joiningDate || key >= joiningDate) && (!leavingDate || key <= leavingDate);
};

const employmentStatus = (employee, date) => {
  const key = dateKey(date);
  const joiningDate = dateKey(employee?.joiningDate || employee?.teacherProfile?.joiningDate);
  const leavingDate = dateKey(employee?.leavingDate || employee?.teacherProfile?.leavingDate);
  if (joiningDate && key < joiningDate) return "not_joined";
  if (leavingDate && key > leavingDate) return "left";
  return "employed";
};

module.exports = { dateKey, employmentStatus, isWithinEmployment };
