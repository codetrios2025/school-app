import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configureStore } from "@reduxjs/toolkit";
import { MemoryRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { beforeEach, describe, expect, it, vi } from "vitest";
import API from "../services/api";
import StaffAttendancePage from "./StaffAttendancePage";

vi.mock("../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}));
vi.mock("../features/auth/permissions", () => ({
  usePermission: () => true,
}));

describe("staff attendance status editing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    API.get.mockImplementation((path) => {
      if (path === "/staff-hr/today") {
        return Promise.resolve({
          data: {
            data: [{
              _id: "teacher-1",
              employeeType: "teacher",
              name: "Riya Sharma",
              editable: true,
              status: "not_marked",
            }],
            dayOff: null,
            locked: false,
          },
        });
      }
      if (path === "/staff-hr/settings") {
        return Promise.resolve({ data: { data: {} } });
      }
      return Promise.reject(new Error(`Unexpected GET ${path}`));
    });
  });

  it("shows individual and bulk status changes before saving", async () => {
    const user = userEvent.setup();
    const store = configureStore({
      reducer: { auth: (state = { user: { roleName: "HR Manager" } }) => state },
    });
    render(<Provider store={store}><MemoryRouter><StaffAttendancePage /></MemoryRouter></Provider>);

    const status = await screen.findByRole("combobox", {
      name: "Attendance status for Riya Sharma",
    });
    await user.selectOptions(status, "late");
    expect(status.value).toBe("late");

    await user.click(screen.getByRole("button", { name: "Mark all present" }));
    expect(status.value).toBe("present");
  });
});
