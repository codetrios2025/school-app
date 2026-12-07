import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import API from "../services/api";
import CalendarDateWarning from "./CalendarDateWarning";

vi.mock("../services/api", () => ({
  default: { get: vi.fn() },
}));

describe("CalendarDateWarning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("warns when a fee or schedule date falls on a holiday", async () => {
    API.get.mockResolvedValue({
      data: { data: { isHoliday: true, isWeeklyOff: false, title: "Winter Break" } },
    });

    render(<CalendarDateWarning date="2027-01-04" classId="class-1" purpose="The assignment due date" />);

    expect(await screen.findByText("Holiday: Winter Break. The assignment due date falls on a non-working day.")).toBeTruthy();
    expect(API.get).toHaveBeenCalledWith("/events/date-warning", {
      params: { date: "2027-01-04", classId: "class-1" },
    });
  });
});
