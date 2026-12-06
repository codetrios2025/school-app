import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import PortalPage from "./PortalPage";
import { useSelector } from "react-redux";

vi.mock("../services/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("react-redux", () => ({ useSelector: vi.fn() }));

let portalRole;
const setPortalState = () => useSelector.mockImplementation((selector) => selector({
  portal: {
    children: [{ _id: "student-1", name: "Meera Patel" }],
    selectedStudentId: "student-1",
    childrenStatus: "succeeded",
    childrenError: "",
  },
  auth: { user: { id: "portal-user", role: portalRole } },
}));

describe("PortalPage attendance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    portalRole = "student";
    setPortalState();
    API.get.mockResolvedValue({
      data: { data: { records: [], summary: { total: 0, present: 0, absent: 0, percentage: 0 } } },
    });
  });

  it("requests a 1-based YYYY-MM month and renders an empty calendar without an error", async () => {
    render(
      <MemoryRouter>
        <PortalPage page="attendance" title="Attendance" />
      </MemoryRouter>,
    );

    const monthInput = await screen.findByLabelText("Attendance month");
    fireEvent.change(monthInput, { target: { value: "2099-01" } });

    await waitFor(() => {
      expect(API.get).toHaveBeenLastCalledWith("/portal/attendance", {
        params: { studentId: "student-1", month: "2099-01" },
      });
    });
    expect(await screen.findByText("Monthly attendance")).toBeTruthy();
    expect(screen.queryByText("Unable to load portal information")).toBeNull();
  });
});

describe("PortalPage assignment submissions", () => {
  const assignment = {
    _id: "assignment-1",
    title: "Fractions practice",
    description: "Complete the worksheet.",
    dueDate: "2099-12-31T00:00:00.000Z",
    status: "active",
    allowLateSubmission: true,
    allowMarkAsDone: true,
    maxMarks: 10,
    subjectId: { name: "Math" },
  };
  let submitted;

  beforeEach(() => {
    vi.clearAllMocks();
    portalRole = "student";
    submitted = false;
    setPortalState();
    API.get.mockImplementation((url) => {
      if (url === "/portal/assignments") {
        return Promise.resolve({
          data: { data: [{ ...assignment, studentStatus: submitted ? "submitted" : "pending" }] },
        });
      }
      if (url === `/portal/assignments/${assignment._id}`) {
        return Promise.resolve({
          data: {
            data: {
              assignment,
              submission: submitted
                ? { _id: "submission-1", status: "submitted", text: "My response", attachments: [] }
                : null,
            },
          },
        });
      }
      return Promise.resolve({ data: { data: {} } });
    });
    API.post.mockImplementation(async (_url, body) => {
      submitted = true;
      return { data: { success: true, data: body } };
    });
  });

  it("lets a student submit work and renders the own submission status", async () => {
    render(
      <MemoryRouter>
        <PortalPage page="assignments" title="Assignments" />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Open & submit" }));
    fireEvent.change(await screen.findByLabelText("Your response"), {
      target: { value: "My response" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    await waitFor(() => expect(API.post).toHaveBeenCalledTimes(1));
    expect(API.post.mock.calls[0][0]).toBe(
      "/portal/assignments/assignment-1/submissions?studentId=student-1",
    );
    expect(API.post.mock.calls[0][1].get("text")).toBe("My response");
    expect(await screen.findByText("submitted")).toBeTruthy();
  });

  it("keeps the assignment status read-only for a parent", async () => {
    portalRole = "parent";
    render(
      <MemoryRouter>
        <PortalPage page="assignments" title="Assignments" />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "View" }));
    expect(await screen.findByText("Parents can view submission status but cannot submit work.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark as done" })).toBeNull();
  });
});
