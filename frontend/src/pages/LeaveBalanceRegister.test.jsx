import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { configureStore } from "@reduxjs/toolkit";
import { MemoryRouter, useLocation } from "react-router-dom";
import { Provider } from "react-redux";
import { beforeEach, describe, expect, it, vi } from "vitest";
import API from "../services/api";
import LeavePage from "./LeavePage";
import MyHRPage from "./MyHRPage";

vi.mock("../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn() },
}));
vi.mock("../features/auth/permissions", () => ({
  usePermission: () => true,
}));

const employee = {
  _id: "teacher-1",
  employeeType: "teacher",
  name: "Asha Patel",
  employeeId: "T-100",
  designation: "Senior Teacher",
  department: "Science",
};
const leaveType = {
  _id: "annual-1",
  name: "Annual",
  active: true,
  paid: true,
  daysPerYear: 12,
  applicableTo: ["teacher"],
};
const balance = {
  _id: "teacher:teacher-1:annual-1",
  employeeType: "teacher",
  employeeId: "teacher-1",
  employeeName: employee.name,
  employeeCode: employee.employeeId,
  employeeRole: "Teacher · Senior Teacher",
  designation: employee.designation,
  department: employee.department,
  leaveTypeId: "annual-1",
  leaveTypeName: leaveType.name,
  year: 2026,
  opening: 10,
  accrued: 2,
  used: 2,
  adjusted: 0,
  balance: 10,
  adjustments: [],
};
const myHrDataFor = (params = {}) => {
  const date = new Date();
  const year = Number(params.year) || date.getFullYear();
  const month = Number(params.month) || date.getMonth() + 1;
  const monthText = String(month).padStart(2, "0");
  const lastDay = new Date(year, month, 0).getDate();
  const day = (number, status, dayOff = null) => ({
    date: `${year}-${monthText}-${String(number).padStart(2, "0")}`,
    status,
    checkIn: status === "half_day" ? `${year}-06-05T03:30:00.000Z` : null,
    checkOut: status === "half_day" ? `${year}-06-05T08:30:00.000Z` : null,
    dayOff,
  });
  return {
    employee,
    today: `${year}-${monthText}-${String(lastDay).padStart(2, "0")}`,
    todayRecord: { status: "half_day", checkIn: "2026-06-05T03:30:00.000Z" },
    leaveBalances: [{ ...leaveType, ...balance, _id: leaveType._id, daysPerYear: 12 }],
    leaveRequests: [{
      _id: "pending-1",
      leaveTypeId: { _id: "annual-1", name: "Annual" },
      days: 1,
      status: "pending",
    }],
    attendance: [],
    calendarDays: [
      day(3, "present"),
      day(5, "half_day"),
      day(6, "holiday", { isHoliday: true, isWeeklyOff: false, title: "Founders Day" }),
      day(7, "weekly_off", { isHoliday: false, isWeeklyOff: true, title: "Sunday weekly off" }),
    ],
    checkInEnabled: false,
  };
};

function LocationText() {
  const location = useLocation();
  return <output aria-label="Current URL">{location.pathname}{location.search}</output>;
}

const renderInRouter = (component, entry) => render(
  <Provider store={configureStore({
    reducer: { auth: (state = { user: { id: "teacher-1", role: "teacher" } }) => state },
  })}>
    <MemoryRouter initialEntries={[entry]}>
      {component}
      <LocationText />
    </MemoryRouter>
  </Provider>,
);

describe("leave balance register and detail drawers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    API.get.mockImplementation((path, options = {}) => {
      if (path === "/staff-hr/leave/requests" && options.params?.employeeId) {
        return Promise.resolve({
          data: {
            data: [{
              _id: "request-1",
              leaveTypeId: { name: "Annual" },
              fromDate: "2026-03-10",
              toDate: "2026-03-11",
              days: 2,
              status: "approved",
              approverId: { name: "HR Manager" },
            }],
          },
        });
      }
      if (path === "/staff-hr/leave/requests") return Promise.resolve({ data: { data: [], summary: {} } });
      if (path === "/staff-hr/leave/balances") return Promise.resolve({ data: { data: [balance], year: 2026 } });
      if (path === "/staff-hr/leave/types") return Promise.resolve({ data: { data: [leaveType] } });
      if (path === "/staff-hr/employees") return Promise.resolve({ data: { data: [employee] } });
      if (path === "/staff-hr/leave/settings") return Promise.resolve({ data: { data: { yearBasis: "calendar", firstApprover: "hr_manager" } } });
      if (path === "/staff-hr/my") {
        return Promise.resolve({
          data: {
            data: myHrDataFor(options.params),
          },
        });
      }
      if (path === "/staff-hr/leave/my-history") return Promise.resolve({ data: { data: [] } });
      return Promise.reject(new Error(`Unexpected GET ${path}`));
    });
  });

  it("shows only employee totals and a View action that opens the URL-addressable drawer", async () => {
    const user = userEvent.setup();
    renderInRouter(<LeavePage />, "/leave");

    await waitFor(() => expect(API.get).toHaveBeenCalledWith("/staff-hr/employees"));
    expect(await screen.findByText("10 days left")).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Annual" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "View Asha Patel leave balance" }));

    expect(await screen.findByRole("heading", { name: "Asha Patel" })).toBeTruthy();
    expect(await screen.findByText("Annual · 2 day(s)")).toBeTruthy();
    expect(screen.getByText("Approver: HR Manager")).toBeTruthy();
    expect(screen.getByLabelText("Current URL").textContent).toBe("/leave?employee=teacher-1");
    expect(API.get).toHaveBeenCalledWith("/staff-hr/leave/requests", {
      params: { employeeType: "teacher", employeeId: "teacher-1", year: "2026" },
    });
  }, 10000);

  it("opens the balance drawer when the employee row is clicked", async () => {
    const user = userEvent.setup();
    renderInRouter(<LeavePage />, "/leave");

    await user.click(await screen.findByText("Asha Patel"));
    expect(await screen.findByRole("heading", { name: "Asha Patel" })).toBeTruthy();
    expect(screen.getByLabelText("Current URL").textContent).toBe("/leave?employee=teacher-1");
  }, 10000);

  it("presets adjustment to the drawer employee and keeps the drawer open after saving", async () => {
    const user = userEvent.setup();
    renderInRouter(<LeavePage />, "/leave");

    await user.click(await screen.findByRole("button", { name: "View Asha Patel leave balance" }));
    await user.click(await screen.findByRole("button", { name: "Adjust leave balance" }));
    expect(screen.getByLabelText("Employee").value).toBe("Asha Patel · T-100");
    expect(screen.queryByLabelText("Employee *")).toBeNull();

    await user.type(screen.getByLabelText("Adjustment (+/- days) *"), "2");
    await user.type(screen.getByLabelText("Reason *"), "Approved correction");
    expect(screen.getByText(/Balance preview:/).textContent).toContain("10 → 12 days");
    await user.click(screen.getByRole("button", { name: "Save adjustment" }));

    await waitFor(() => expect(API.patch).toHaveBeenCalledWith("/staff-hr/leave/balances", {
      employeeType: "teacher",
      employeeId: "teacher-1",
      leaveTypeId: "annual-1",
      year: 2026,
      adjustment: 2,
      reason: "Approved correction",
    }));
    await waitFor(() => {
      expect(API.get.mock.calls.filter(([path]) => path === "/staff-hr/leave/balances").length).toBeGreaterThan(1);
      expect(API.get.mock.calls.filter(([path, options]) =>
        path === "/staff-hr/leave/requests" && options.params?.employeeId === "teacher-1").length).toBeGreaterThan(1);
    });
    expect(screen.getByRole("heading", { name: "Asha Patel" })).toBeTruthy();
    expect(screen.getByLabelText("Current URL").textContent).toBe("/leave?employee=teacher-1");
  }, 10000);

  it("presets on-behalf leave requests to the employee whose drawer is open", async () => {
    const user = userEvent.setup();
    renderInRouter(<LeavePage />, "/leave");

    await user.click(await screen.findByRole("button", { name: "View Asha Patel leave balance" }));
    await user.click(await screen.findByRole("button", { name: "Apply leave on behalf" }));
    expect(screen.getByLabelText("Employee").value).toBe("Asha Patel · T-100");
    expect(screen.queryByLabelText("Employee *")).toBeNull();

    await user.selectOptions(screen.getByLabelText("Leave type *"), "annual-1");
    fireEvent.change(screen.getByLabelText("From *"), { target: { value: "2026-07-14" } });
    fireEvent.change(screen.getByLabelText("To *"), { target: { value: "2026-07-14" } });
    await user.type(screen.getByLabelText("Reason *"), "HR entered request");
    expect(screen.getByLabelText("From *").value).toBe("2026-07-14");
    expect(screen.getByLabelText("To *").value).toBe("2026-07-14");
    await user.click(screen.getByRole("button", { name: "Submit leave request" }));

    await waitFor(() => {
      const requestCall = API.post.mock.calls.find(([path]) => path === "/staff-hr/leave/requests/on-behalf");
      expect(requestCall).toBeTruthy();
      expect(Array.from(requestCall[1].entries())).toContainEqual(["employeeId", "teacher-1"]);
      expect(Array.from(requestCall[1].entries())).toContainEqual(["employeeType", "teacher"]);
    });
    expect(screen.getByLabelText("Current URL").textContent).toBe("/leave?employee=teacher-1");
    expect(screen.getByRole("heading", { name: "Asha Patel" })).toBeTruthy();
  }, 10000);

  it("keeps long history and adjustment lists in fixed, independently scrolling panels", async () => {
    const user = userEvent.setup();
    const originalGet = API.get.getMockImplementation();
    API.get.mockImplementation((path, options = {}) => {
      if (path === "/staff-hr/leave/balances") {
        return Promise.resolve({
          data: {
            year: 2026,
            data: [{
              ...balance,
              adjustments: Array.from({ length: 40 }, (_, index) => ({
                _id: `adjustment-${index}`,
                amount: 0.5,
                reason: `Adjustment reason ${index}`,
                createdAt: "2026-03-01T00:00:00.000Z",
              })),
            }],
          },
        });
      }
      if (path === "/staff-hr/leave/requests" && options.params?.employeeId) {
        return Promise.resolve({
          data: {
            data: Array.from({ length: 40 }, (_, index) => ({
              _id: `request-${index}`,
              leaveTypeId: { name: `Leave ${index}` },
              fromDate: "2026-03-10",
              toDate: "2026-03-10",
              days: 1,
              status: "approved",
              approverId: { name: "HR Manager" },
            })),
          },
        });
      }
      return originalGet(path, options);
    });

    renderInRouter(<LeavePage />, "/leave");
    await user.click(await screen.findByRole("button", { name: "View Asha Patel leave balance" }));
    await screen.findByText("Leave 39 · 1 day(s)");

    expect(screen.getByTestId("leave-history-panel").className).toContain("max-h-[280px]");
    expect(screen.getByTestId("leave-history-scroll").className).toContain("overflow-y-auto");
    expect(screen.getByTestId("leave-history-list").querySelectorAll("li")).toHaveLength(40);
    expect(screen.getByTestId("leave-adjustments-panel").className).toContain("max-h-[280px]");
    expect(screen.getByTestId("leave-adjustments-scroll").className).toContain("overflow-y-auto");
    expect(screen.getByTestId("leave-adjustments-list").querySelectorAll("li")).toHaveLength(40);
    expect(document.querySelector(".detail-drawer__layout")).toBeTruthy();
  });

  it("shows the balance drawer in My HR only when the URL identifies the signed-in employee", async () => {
    renderInRouter(<MyHRPage />, "/my-hr?employee=another-employee");

    await waitFor(() => {
      expect(screen.getByLabelText("Current URL").textContent).toBe("/my-hr");
    });
    expect(screen.queryByRole("heading", { name: "Asha Patel" })).toBeNull();
    expect(API.get).not.toHaveBeenCalledWith("/staff-hr/leave/my-history", expect.anything());
  });

  it("loads the signed-in employee's own leave history when opening My HR details", async () => {
    renderInRouter(<MyHRPage />, "/my-hr?employee=teacher-1");

    expect(await screen.findByRole("heading", { name: "Asha Patel" })).toBeTruthy();
    await waitFor(() => {
      expect(API.get).toHaveBeenCalledWith("/staff-hr/leave/my-history", { params: { year: "2026" } });
    });
  });

  it("renders formatted status, leave progress cards, and a navigable monthly calendar", async () => {
    const user = userEvent.setup();
    renderInRouter(<MyHRPage />, "/my-hr");

    expect(await screen.findByText("Founders Day")).toBeTruthy();
    expect((await screen.findAllByText("Half day")).length).toBeGreaterThan(0);
    expect(screen.getByText("of 12 days")).toBeTruthy();
    expect(screen.getByText("Used 2, Pending 1")).toBeTruthy();
    expect(screen.getByText("Sunday weekly off")).toBeTruthy();
    const initialRequest = API.get.mock.calls.find(([path]) => path === "/staff-hr/my");
    expect(initialRequest[1].params.month).toBeGreaterThanOrEqual(1);
    expect(initialRequest[1].params.month).toBeLessThanOrEqual(12);

    const initialMonth = initialRequest[1].params.month;
    const initialYear = initialRequest[1].params.year;
    const halfDayLabel = new Date(initialYear, initialMonth - 1, 5).toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
    await user.click(screen.getByRole("button", { name: halfDayLabel }));
    expect(await screen.findByRole("dialog", { name: /Attendance details for/ })).toBeTruthy();
    expect(screen.getByText(/Check-in:/).textContent).toContain("Check-out:");
    await user.click(screen.getByRole("button", { name: "Previous month" }));
    await waitFor(() => {
      const monthRequests = API.get.mock.calls.filter(([path]) => path === "/staff-hr/my");
      expect(monthRequests[monthRequests.length - 1][1].params).toEqual({
        month: initialMonth === 1 ? 12 : initialMonth - 1,
        year: initialMonth === 1 ? initialYear - 1 : initialYear,
      });
    });
  });

  it("shows Not joined for days before the joining date and disables check-in", async () => {
    API.get.mockImplementation((path, options = {}) => {
      if (path === "/staff-hr/my") {
        const monthData = myHrDataFor(options.params);
        const monthText = String(options.params.month).padStart(2, "0");
        const beforeJoin = `${options.params.year}-${monthText}-10`;
        const today = `${options.params.year}-${monthText}-15`;
        return Promise.resolve({
          data: {
            data: {
              ...monthData,
              employee: { ...employee, joiningDate: `${options.params.year}-${monthText}-16` },
              today,
              todayRecord: { status: "present", checkIn: "2026-06-05T03:30:00.000Z" },
              checkInEnabled: true,
              calendarDays: [
                { date: beforeJoin, status: "not_joined", employmentStatus: "not_joined" },
                { date: today, status: "not_joined", employmentStatus: "not_joined" },
                { date: `${options.params.year}-${monthText}-16`, status: null, employmentStatus: "employed" },
              ],
            },
          },
        });
      }
      return Promise.reject(new Error(`Unexpected GET ${path}`));
    });
    renderInRouter(<MyHRPage />, "/my-hr");

    expect((await screen.findAllByText("Not joined")).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("button", { name: /Check in/ })).toBeNull();
    expect(screen.getByText("Today's attendance").parentElement.textContent).toContain("Not joined");
  });

  it("shows a blank calendar without an error when the selected month has no data", async () => {
    API.get.mockImplementation((path, options = {}) => {
      if (path === "/staff-hr/my") {
        return Promise.resolve({ data: { data: { ...myHrDataFor(options.params), calendarDays: [] } } });
      }
      if (path === "/staff-hr/leave/my-history") return Promise.resolve({ data: { data: [] } });
      return Promise.reject(new Error(`Unexpected GET ${path}`));
    });
    renderInRouter(<MyHRPage />, "/my-hr");

    expect(await screen.findByText("No attendance records for this month.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("button").filter((button) => /^\w+,/.test(button.getAttribute("aria-label") || "")).length).toBeGreaterThan(0);
  });
});
