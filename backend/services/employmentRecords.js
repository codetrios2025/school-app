const StaffAttendance = require("../models/StaffAttendance");
const LeaveRequest = require("../models/LeaveRequest");

const scopedFilter = ({ organizationId, branchId, employeeType, employeeId }) => ({
  organizationId,
  branchId: branchId || null,
  employeeType,
  employeeId,
});

const findEmploymentConflicts = async ({
  organizationId,
  branchId,
  employeeType,
  employeeId,
  joiningDate,
  leavingDate,
}) => {
  const bounds = [];
  if (joiningDate) {
    bounds.push({ date: { $lt: joiningDate } });
  }
  if (leavingDate) {
    bounds.push({ date: { $gt: leavingDate } });
  }
  const leaveBounds = [];
  if (joiningDate) leaveBounds.push({ fromDate: { $lt: joiningDate } });
  if (leavingDate) leaveBounds.push({ toDate: { $gt: leavingDate } });
  if (!bounds.length) return { attendance: 0, leave: 0 };
  const filter = scopedFilter({ organizationId, branchId, employeeType, employeeId });
  const [attendance, leave] = await Promise.all([
    StaffAttendance.countDocuments({ ...filter, $or: bounds }),
    leaveBounds.length
      ? LeaveRequest.countDocuments({ ...filter, $or: leaveBounds })
      : 0,
  ]);
  return { attendance, leave };
};

module.exports = { findEmploymentConflicts };
