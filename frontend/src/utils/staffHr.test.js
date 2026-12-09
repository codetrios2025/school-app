import { describe, expect, it } from "vitest";
import { formatStaffHrStatus } from "./staffHr";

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
    ].map(formatStaffHrStatus)).toEqual([
      "Present",
      "Absent",
      "Late",
      "Half day",
      "On leave",
      "Holiday",
      "Weekly off",
      "Not marked",
    ]);
  });
});
