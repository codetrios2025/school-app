const integer = (value, label) => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new TypeError(`${label} must be a non-negative integer`);
  }
  return parsed;
};
const { dateKey, isWithinEmployment } = require("./employment");

const roundHalfUp = (numerator, denominator) => {
  const top = BigInt(numerator);
  const bottom = BigInt(denominator);
  if (bottom <= 0n) throw new RangeError("The denominator must be positive");
  const sign = top < 0n ? -1n : 1n;
  const absolute = top < 0n ? -top : top;
  const rounded = (absolute + bottom / 2n) / bottom;
  const result = Number(sign * rounded);
  if (!Number.isSafeInteger(result)) throw new RangeError("The rounded amount exceeds the safe integer range");
  return result;
};

const percentOfPaise = (amountPaise, rateBps) =>
  roundHalfUp(BigInt(integer(amountPaise, "Amount")) * BigInt(integer(rateBps, "Rate")), 10000n);

const proratePaise = (amountPaise, paidDayHalfUnits, daysInMonth) => {
  const amount = integer(amountPaise, "Amount");
  const halfUnits = integer(paidDayHalfUnits, "Paid days");
  const days = integer(daysInMonth, "Days in month");
  if (days < 1 || halfUnits > days * 2) throw new RangeError("Paid days are outside the month");
  return roundHalfUp(BigInt(amount) * BigInt(halfUnits), BigInt(days * 2));
};

const componentMonthlyAmount = (component, basicPaise) =>
  component.calculation === "percent_of_basic"
    ? percentOfPaise(basicPaise, component.rateBps || 0)
    : integer(component.amountPaise || 0, "Component amount");

const salaryAmounts = (salary) => {
  const components = salary ? salary.components : [];
  if (!Array.isArray(components)) throw new TypeError("Salary components must be an array");
  if (components.some((component) => !component || typeof component.name !== "string")) {
    throw new TypeError("Each salary component must have a name");
  }
  const basic = components.find((component) =>
    component.type === "earning" && component.name.trim().toLowerCase() === "basic");
  const basicPaise = basic ? componentMonthlyAmount(basic, 0) : 0;
  const values = components.map((component) => ({
    ...component,
    monthlyAmountPaise: componentMonthlyAmount(component, basicPaise),
  }));
  const grossPaise = values
    .filter((component) => component.type === "earning")
    .reduce((total, component) => total + component.monthlyAmountPaise, 0);
  return { values, basicPaise, grossPaise };
};

const dateInRange = (date, fromDate, toDate) => date >= fromDate && date <= toDate;
const dayText = (year, month, day) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const isEligibleForPayrollMonth = (employee, month) => {
  const status = String(employee?.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      ["inactive", "left", "left_before_month", "left_before_the_month"].includes(status)) return false;
  const [year, monthNumber] = month.split("-").map(Number);
  const start = `${month}-01`;
  const end = dayText(year, monthNumber, new Date(Date.UTC(year, monthNumber, 0)).getUTCDate());
  const joiningDate = dateKey(employee?.joiningDate);
  const leavingDate = dateKey(employee?.leavingDate);
  if (!joiningDate) return false;
  if (joiningDate && leavingDate && leavingDate < joiningDate) return false;
  return joiningDate <= end && (!leavingDate || leavingDate >= start);
};

const leaveForDay = (record, date, leavesById, approvedLeaves) => {
  if (record?.leaveRequestId && leavesById.has(String(record.leaveRequestId))) {
    return leavesById.get(String(record.leaveRequestId));
  }
  return approvedLeaves.find((leave) => dateInRange(date, leave.fromDate, leave.toDate)) || null;
};

const statutoryAmount = (basePaise, rateBps, ceilingPaise) => {
  const base = Number.isSafeInteger(ceilingPaise) && ceilingPaise >= 0
    ? Math.min(basePaise, ceilingPaise)
    : basePaise;
  return percentOfPaise(base, rateBps || 0);
};

const professionalTaxFor = (grossPaise, slabs = []) => {
  const slab = (Array.isArray(slabs) ? slabs : []).find((item) =>
    grossPaise >= item.fromPaise &&
    (item.toPaise == null || grossPaise <= item.toPaise));
  return slab ? integer(slab.amountPaise, "Professional tax") : 0;
};

const calculatePayrollEmployee = ({
  month,
  salary,
  attendance = [],
  dayOffs = new Map(),
  approvedLeaves = [],
  advances = [],
  statutorySettings = {},
  oneTimeItems = [],
  employee = {},
}) => {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new TypeError("Month must use YYYY-MM");
  if (!Array.isArray(oneTimeItems)) throw new TypeError("One-time payroll items must be an array");
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const attendanceByDay = new Map(attendance.map((record) => [record.date, record]));
  const leavesById = new Map(approvedLeaves.map((leave) => [String(leave._id), leave]));
  let paidDayHalfUnits = 0;
  let lopDayHalfUnits = 0;
  let unmarkedDays = 0;
  let employedDays = 0;
  const warnings = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = dayText(year, monthNumber, day);
    if (!isWithinEmployment(employee, date)) continue;
    employedDays += 1;
    if (dayOffs.has(date)) {
      paidDayHalfUnits += 2;
      continue;
    }
    const record = attendanceByDay.get(date);
    if (!record) {
      lopDayHalfUnits += 2;
      unmarkedDays += 1;
      continue;
    }
    if (record.status === "present" || record.status === "late") {
      paidDayHalfUnits += 2;
    } else if (record.status === "absent") {
      lopDayHalfUnits += 2;
    } else if (record.status === "half_day") {
      paidDayHalfUnits += 1;
      lopDayHalfUnits += 1;
    } else if (record.status === "on_leave") {
      const leave = leaveForDay(record, date, leavesById, approvedLeaves);
      if (!leave) {
        lopDayHalfUnits += 2;
        warnings.push(`Approved leave details are missing for ${date}`);
      } else if (leave.halfDay && !leave.paid) {
        paidDayHalfUnits += 1;
        lopDayHalfUnits += 1;
      } else if (leave.paid) {
        paidDayHalfUnits += 2;
      } else {
        lopDayHalfUnits += 2;
      }
    } else {
      lopDayHalfUnits += 2;
      unmarkedDays += 1;
    }
  }

  if (unmarkedDays) warnings.push(`${unmarkedDays} working day(s) have no attendance record`);
  const { values, basicPaise, grossPaise: monthlyGrossPaise } = salaryAmounts(salary || { components: [] });
  if (!salary && employedDays > 0) warnings.push("Salary structure missing");
  const proratedGrossPaise = proratePaise(monthlyGrossPaise, paidDayHalfUnits, daysInMonth);
  const earnings = [];
  let proratedComponentGross = 0;
  values.filter((component) => component.type === "earning").forEach((component) => {
    const amountPaise = proratePaise(component.monthlyAmountPaise, paidDayHalfUnits, daysInMonth);
    proratedComponentGross += amountPaise;
    earnings.push({ name: component.name, amountPaise, taxable: component.taxable });
  });
  if (proratedGrossPaise !== proratedComponentGross) {
    earnings.push({
      name: "Proration rounding adjustment",
      amountPaise: proratedGrossPaise - proratedComponentGross,
      taxable: false,
    });
  }

  const oneTimeEarnings = oneTimeItems
    .filter((item) => item.type !== "deduction")
    .map((item) => ({ name: item.type, amountPaise: integer(item.amountPaise, "One-time item"), reason: item.reason }));
  earnings.push(...oneTimeEarnings);
  const totalGrossPaise = proratedGrossPaise +
    oneTimeEarnings.reduce((sum, item) => sum + item.amountPaise, 0);

  const deductions = [];
  values.filter((component) =>
    component.type === "deduction" &&
      !["pf_employee", "esi_employee", "professional_tax", "advance_recovery"].includes(component.statutoryKey))
    .forEach((component) => {
      const monthlyAmount = component.monthlyAmountPaise;
      const amountPaise = proratePaise(monthlyAmount, paidDayHalfUnits, daysInMonth);
      deductions.push({ name: component.name, amountPaise });
    });

  const proratedBasicPaise = proratePaise(basicPaise, paidDayHalfUnits, daysInMonth);
  const pfBasePaise = statutoryAmount(
    proratedBasicPaise,
    10000,
    statutorySettings.pfWageCeilingPaise,
  );
  const esiBasePaise = statutoryAmount(
    proratedGrossPaise,
    10000,
    statutorySettings.esiWageCeilingPaise,
  );
  const statutoryDeductions = [
    ["PF (employee)", percentOfPaise(pfBasePaise, statutorySettings.pfEmployeeRateBps || 0)],
    ["ESI (employee)", percentOfPaise(esiBasePaise, statutorySettings.esiEmployeeRateBps || 0)],
    ["Professional tax", professionalTaxFor(proratedGrossPaise, statutorySettings.professionalTaxSlabs)],
  ];
  statutoryDeductions.forEach(([name, amountPaise]) => {
    if (amountPaise > 0) deductions.push({ name, amountPaise });
  });

  const employerContributions = [
    ["PF (employer)", percentOfPaise(pfBasePaise, statutorySettings.pfEmployerRateBps || 0)],
    ["ESI (employer)", percentOfPaise(esiBasePaise, statutorySettings.esiEmployerRateBps || 0)],
  ]
    .filter(([, amountPaise]) => amountPaise > 0)
    .map(([name, amountPaise]) => ({ name, amountPaise }));

  const oneTimeDeductions = oneTimeItems
    .filter((item) => item.type === "deduction")
    .map((item) => ({ name: "One-time deduction", amountPaise: integer(item.amountPaise, "One-time item"), reason: item.reason }));
  deductions.push(...oneTimeDeductions);
  let remainingInstallmentPaise = 0;
  const recoveredAdvances = [];
  for (const advance of advances) {
    if (advance.status !== "active" || advance.startMonth > month) continue;
    const amountPaise = Math.min(
      integer(advance.balancePaise, "Advance balance"),
      integer(advance.monthlyInstallmentPaise, "Advance installment"),
      Math.max(0, totalGrossPaise - deductions.reduce((sum, item) => sum + item.amountPaise, 0) - remainingInstallmentPaise),
    );
    if (!amountPaise) continue;
    recoveredAdvances.push({ advanceId: advance._id, amountPaise });
    remainingInstallmentPaise += amountPaise;
  }
  if (remainingInstallmentPaise > 0) {
    deductions.push({ name: "Advance recovery", amountPaise: remainingInstallmentPaise });
  }

  const totalDeductionsPaise = deductions.reduce((sum, item) => sum + item.amountPaise, 0);
  const netPaise = totalGrossPaise - totalDeductionsPaise;
  if (netPaise < 0) warnings.push("Net pay is negative");
  return {
    daysInMonth,
    paidDayHalfUnits,
    lopDayHalfUnits,
    grossPaise: totalGrossPaise,
    deductionsPaise: totalDeductionsPaise,
    netPaise,
    earnings,
    deductions,
    employerContributions,
    recoveredAdvances,
    warnings,
  };
};

module.exports = {
  calculatePayrollEmployee,
  componentMonthlyAmount,
  isEligibleForPayrollMonth,
  percentOfPaise,
  proratePaise,
  roundHalfUp,
  salaryAmounts,
};
