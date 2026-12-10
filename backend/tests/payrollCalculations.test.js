const assert = require("node:assert/strict");
const test = require("node:test");
const {
  calculatePayrollEmployee,
  isEligibleForPayrollMonth,
  percentOfPaise,
  proratePaise,
  roundHalfUp,
} = require("../services/payrollCalculations");

const dailyAttendance = (month, statuses) => statuses.map((status, index) => ({
  date: `${month}-${String(index + 1).padStart(2, "0")}`,
  status,
}));

test("monthly gross is prorated by paid days using paise and half-up rounding", () => {
  const result = calculatePayrollEmployee({
    month: "2026-04",
    salary: {
      components: [{
        name: "Basic",
        type: "earning",
        calculation: "fixed_amount",
        amountPaise: 1500000,
      }],
    },
    attendance: dailyAttendance("2026-04", [
      ...Array(28).fill("present"),
      "absent",
      "absent",
    ]),
  });

  assert.equal(result.daysInMonth, 30);
  assert.equal(result.paidDayHalfUnits, 56);
  assert.equal(result.lopDayHalfUnits, 4);
  assert.equal(result.grossPaise, 1400000);
  assert.equal(result.netPaise, 1400000);
});

test("half days count as half paid and half loss-of-pay, while calendar days off are paid", () => {
  const attendance = dailyAttendance("2026-04", [
    "half_day",
    "absent",
    ...Array(28).fill("present"),
  ]);
  const dayOffs = new Map([["2026-04-02", { isHoliday: true, title: "School holiday" }]]);
  const result = calculatePayrollEmployee({
    month: "2026-04",
    salary: {
      components: [{
        name: "Basic",
        type: "earning",
        calculation: "fixed_amount",
        amountPaise: 1500000,
      }],
    },
    attendance,
    dayOffs,
  });

  assert.equal(result.paidDayHalfUnits, 59);
  assert.equal(result.lopDayHalfUnits, 1);
  assert.equal(result.grossPaise, 1475000);
});

test("approved paid and unpaid leave use leave type settings and half-day rules", () => {
  const attendance = [
    { date: "2026-04-01", status: "on_leave", leaveRequestId: "paid-full" },
    { date: "2026-04-02", status: "on_leave", leaveRequestId: "unpaid-half" },
    ...Array.from({ length: 28 }, (_, index) => ({
      date: `2026-04-${String(index + 3).padStart(2, "0")}`,
      status: "present",
    })),
  ];
  const result = calculatePayrollEmployee({
    month: "2026-04",
    salary: {
      components: [{
        name: "Basic",
        type: "earning",
        calculation: "fixed_amount",
        amountPaise: 1500000,
      }],
    },
    attendance,
    approvedLeaves: [
      { _id: "paid-full", fromDate: "2026-04-01", toDate: "2026-04-01", paid: true },
      { _id: "unpaid-half", fromDate: "2026-04-02", toDate: "2026-04-02", paid: false, halfDay: true },
    ],
  });

  assert.equal(result.paidDayHalfUnits, 59);
  assert.equal(result.lopDayHalfUnits, 1);
});

test("statutory deductions use effective supplied rates and ceilings", () => {
  const result = calculatePayrollEmployee({
    month: "2026-04",
    salary: {
      components: [{
        name: "Basic",
        type: "earning",
        calculation: "fixed_amount",
        amountPaise: 1000000,
      }],
    },
    attendance: dailyAttendance("2026-04", Array(30).fill("present")),
    statutorySettings: {
      pfEmployeeRateBps: 1000,
      pfEmployerRateBps: 500,
      pfWageCeilingPaise: 800000,
      esiEmployeeRateBps: 100,
      esiEmployerRateBps: 200,
      esiWageCeilingPaise: 1200000,
      professionalTaxSlabs: [{ fromPaise: 900000, toPaise: null, amountPaise: 2500 }],
    },
  });

  assert.deepEqual(result.deductions.map((item) => [item.name, item.amountPaise]), [
    ["PF (employee)", 80000],
    ["ESI (employee)", 10000],
    ["Professional tax", 2500],
  ]);
  assert.deepEqual(result.employerContributions.map((item) => item.amountPaise), [40000, 20000]);
  assert.equal(result.netPaise, 907500);
});

test("money helpers round half up and reject fractional paise", () => {
  assert.equal(roundHalfUp(5, 2), 3);
  assert.equal(percentOfPaise(101, 5000), 51);
  assert.equal(proratePaise(100, 1, 3), 17);
  assert.throws(() => proratePaise(100.5, 1, 3), /integer/);
});

test("calculation handles absent statutory slabs and rejects malformed payroll item lists", () => {
  const salary = {
    components: [{
      name: "Basic",
      type: "earning",
      calculation: "fixed_amount",
      amountPaise: 10000,
    }],
  };
  assert.doesNotThrow(() => calculatePayrollEmployee({
    month: "2026-04",
    salary,
    attendance: dailyAttendance("2026-04", Array(30).fill("present")),
    statutorySettings: { professionalTaxSlabs: null },
  }));
  assert.throws(() => calculatePayrollEmployee({
    month: "2026-04",
    salary,
    oneTimeItems: {},
  }), /One-time payroll items must be an array/);
});

test("salary is prorated from the joining date and is zero for earlier months", () => {
  const salary = {
    components: [{
      name: "Basic",
      type: "earning",
      calculation: "fixed_amount",
      amountPaise: 1500000,
    }],
  };
  const december = calculatePayrollEmployee({
    month: "2026-12",
    salary,
    employee: { joiningDate: "2026-12-16" },
    attendance: dailyAttendance("2026-12", Array(31).fill("present")),
  });
  assert.equal(december.daysInMonth, 31);
  assert.equal(december.paidDayHalfUnits, 32);
  assert.equal(december.lopDayHalfUnits, 0);
  assert.equal(december.grossPaise, 774194);

  const november = calculatePayrollEmployee({
    month: "2026-11",
    salary,
    employee: { joiningDate: "2026-12-16" },
    attendance: dailyAttendance("2026-11", Array(30).fill("present")),
  });
  assert.equal(november.paidDayHalfUnits, 0);
  assert.equal(november.lopDayHalfUnits, 0);
  assert.equal(november.grossPaise, 0);
  assert.equal(november.warnings.includes("Salary structure missing"), false);
});

test("payroll includes only employees whose employment overlaps the run month", () => {
  const month = "2026-10";
  assert.equal(isEligibleForPayrollMonth({ joiningDate: "2026-12-01" }, month), false);
  assert.equal(isEligibleForPayrollMonth({ joiningDate: "2026-10-16" }, month), true);
  assert.equal(isEligibleForPayrollMonth({ joiningDate: "2026-10-01", leavingDate: "2026-10-01" }, month), true);
  assert.equal(isEligibleForPayrollMonth({ joiningDate: "2026-01-01", leavingDate: "2026-09-30" }, month), false);
  assert.equal(isEligibleForPayrollMonth({ joiningDate: "2026-01-01", status: "inactive" }, month), false);
  assert.equal(isEligibleForPayrollMonth({ joiningDate: "2026-01-01", status: "Left before the month" }, month), false);
  assert.equal(isEligibleForPayrollMonth({ joiningDate: "2026-10-16", leavingDate: "2026-10-15" }, month), false);
  assert.equal(isEligibleForPayrollMonth({ status: "active" }, month), false);
});
