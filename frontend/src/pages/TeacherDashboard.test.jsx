import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import TeacherDashboard from "./TeacherDashboard";

vi.mock("../services/api", () => ({ default: { get: vi.fn() } }));
vi.mock("../components/Can", () => ({ default: ({ children }) => children }));
vi.mock("../components/UpcomingExamsCard", () => ({ default: () => null }));
vi.mock("../components/TodayScheduleCard", () => ({ default: () => null }));

describe("teacher dashboard scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    API.get.mockResolvedValue({
      data: {
        data: {
          teacher: { name: "Amit Choudhary" },
          today: "2026-12-06",
          academicYear: { name: "2026-27" },
          summary: { classes: 1, students: 5, assignments: 1, attendancePending: 1 },
          classes: [],
          assignments: [],
          classworkDue: [{
            _id: "work-1",
            title: "Fractions",
            className: "Grade 6 - A",
            subject: "Mathematics",
            dueDate: "2026-12-10",
            status: "upcoming",
          }],
          recentAttendance: [],
          notifications: [],
        },
      },
    });
  });

  it("shows scoped metrics, teaching help, and linked due classwork", async () => {
    render(<MemoryRouter><TeacherDashboard /></MemoryRouter>);

    expect(await screen.findByText("Active students")).toBeTruthy();
    expect(screen.getByText("5")).toBeTruthy();
    expect(screen.getByText("Subjects you teach in your classes")).toBeTruthy();
    expect(screen.getByText("Attendance to complete")).toBeTruthy();
    expect(screen.getByText("Classwork due")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Fractions/ }).getAttribute("href")).toBe("/assignments");
  });
});
