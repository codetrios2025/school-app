const assert = require("node:assert/strict");
const test = require("node:test");
const { formatPayrollStatus } = require("../services/payrollStatus");

test("payroll statuses use consistent human-readable labels", () => {
  assert.deepEqual(
    ["draft", "calculated", "approved", "paid", "cancelled", "unpaid", "structure_missing", "not_started"]
      .map(formatPayrollStatus),
    ["Draft", "Calculated", "Approved", "Paid", "Cancelled", "Unpaid", "Structure missing", "Not started"],
  );
});
