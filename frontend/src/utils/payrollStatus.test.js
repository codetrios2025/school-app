import { describe, expect, it } from "vitest";
import { formatPayrollStatus } from "./payrollStatus";

describe("payroll status labels", () => {
  it("formats run, payment, and structure statuses consistently", () => {
    expect([
      "draft",
      "calculated",
      "approved",
      "paid",
      "cancelled",
      "unpaid",
      "structure_missing",
      "not_started",
      "left_before_month",
      "Left before the month",
    ].map(formatPayrollStatus)).toEqual([
      "Draft",
      "Calculated",
      "Approved",
      "Paid",
      "Cancelled",
      "Unpaid",
      "Structure missing",
      "Not started",
      "Left before the month",
      "Left before the month",
    ]);
  });
});
