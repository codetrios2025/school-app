import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import API from "../services/api";
import StaffPage from "./StaffPage";

vi.mock("../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() },
}));
vi.mock("../components/UI/PremiumDataTable", () => ({
  default: ({ rowActions }) => (
    <button
      type="button"
      onClick={() => rowActions.edit({
        _id: "staff-1",
        name: "Staff Member",
        email: "staff@example.com",
        employeeId: "S-001",
        designation: "Clerk",
        joiningDate: "2026-06-15T00:00:00.000Z",
        leavingDate: null,
        status: "active",
      })}
    >
      Edit sample staff
    </button>
  ),
}));

describe("Add Staff contact validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    API.get.mockResolvedValue({ data: { data: [] } });
  });

  it("uses the shared phone field in Add Staff and displays its inline validation", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><StaffPage /></MemoryRouter>);
    await user.click(await screen.findByRole("button", { name: "Add staff" }));

    const phone = screen.getByLabelText("Phone");
    expect(screen.queryByLabelText(/Last working day/)).toBeNull();
    await user.type(phone, "jkcsdkjn");
    expect(phone.value).toBe("");
    await user.type(phone, "12345");
    await user.tab();

    expect(screen.getByText("Phone must be 10 digits, with an optional +91 prefix.")).toBeTruthy();
    expect(API.post).not.toHaveBeenCalled();
  }, 15000);

  it("shows an optional, joining-date-bounded last working day only while editing", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><StaffPage /></MemoryRouter>);
    await user.click(await screen.findByRole("button", { name: "Edit sample staff" }));

    const leavingDate = screen.getByLabelText(/Last working day/);
    expect(leavingDate.getAttribute("min")).toBe("2026-06-15");
    expect(leavingDate.required).toBe(false);
    expect(screen.getByText("After this date attendance, leave and salary stop.")).toBeTruthy();
  });
});
