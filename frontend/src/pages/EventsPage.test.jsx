import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSelector } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import EventsPage from "./EventsPage";

vi.mock("../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("react-redux", () => ({ useSelector: vi.fn() }));

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

describe("Events page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSelector.mockImplementation((selector) => selector({
      auth: { user: { role: "admin", roleName: "Org Admin" } },
      academicYear: { selectedYearId: "year-1" },
    }));
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path === "/events"
          ? [{ _id: "event-1", title: "Founders Day", type: "event", startDate: today(), endDate: today(), allDay: true, audience: "all", classIds: [], status: "scheduled", color: "#2563eb" }]
          : path === "/events/classes" ? [] : { weekdays: [], nthWeekdays: [] },
      },
    }));
  });

  it("shows calendar events and offers the shared holiday form", async () => {
    render(<MemoryRouter><EventsPage /></MemoryRouter>);

    expect(await screen.findByText("Founders Day")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add Holiday" }));
    expect(await screen.findByRole("heading", { name: "Add holiday" })).toBeTruthy();
    expect(screen.getByLabelText(/Start date/)).toBeTruthy();
    expect(screen.getByLabelText(/End date/)).toBeTruthy();
  });

  it("previews CSV rows before importing and rejects invalid dates", async () => {
    render(<MemoryRouter><EventsPage /></MemoryRouter>);
    await screen.findByText("Founders Day");
    const file = new File([
      "title,startDate,endDate\nWinter break,2026-12-20,2026-12-31\nBad row,2026-02-31,2026-03-01",
    ], "holidays.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("Import holiday CSV"), { target: { files: [file] } });

    expect(await screen.findByRole("heading", { name: "Preview holiday import" })).toBeTruthy();
    expect(screen.getByText("Winter break")).toBeTruthy();
    expect(screen.getByText("Use valid YYYY-MM-DD dates")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Import 1 holidays" }));
    await waitFor(() => expect(API.post).toHaveBeenCalledWith("/events/import", {
      events: [{
        title: "Winter break",
        startDate: "2026-12-20",
        endDate: "2026-12-31",
        description: "",
        audience: "all",
      }],
    }));
  });

  it("keeps calendar management controls hidden for teachers", async () => {
    useSelector.mockImplementation((selector) => selector({
      auth: { user: { role: "teacher", roleName: "Teacher" } },
      academicYear: { selectedYearId: "year-1" },
    }));
    render(<MemoryRouter><EventsPage /></MemoryRouter>);

    expect(await screen.findByText("Founders Day")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Event" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Holiday" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit Founders Day" })).toBeNull();
  });
});
