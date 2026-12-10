import { describe, expect, it } from "vitest";
import { formatStaffHrStatus, formatStaffRecordStatus } from "./staffHr";

describe("staff HR attendance status labels", () => {
  it("uses readable labels for every attendance status", () => {
    expect([
      "present",
      "absent",
      "late",
      "half_day",
      "on_leave",
      "holiday",
      "weekly_off",
      "not_marked",
      "not_joined",
    ].map(formatStaffHrStatus)).toEqual([
      "Present",
      "Absent",
      "Late",
      "Half day",
      "On leave",
      "Holiday",
      "Weekly off",
      "Not marked",
      "Not joined",
    ]);
  });

  it("marks an employee Left from the day after their last working day", () => {
    expect(formatStaffRecordStatus({
      status: "active",
      leavingDate: "2026-06-15T00:00:00.000Z",
    }, "2026-06-15")).toBe("Active");
    expect(formatStaffRecordStatus({
      status: "active",
      leavingDate: "2026-06-15T00:00:00.000Z",
    }, "2026-06-16")).toBe("Left");
    expect(formatStaffRecordStatus({ status: "inactive" }, "2026-06-16")).toBe("Inactive");
  });
});
