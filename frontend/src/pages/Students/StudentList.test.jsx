import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSelector } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import API from "../../services/api";
import StudentList from "./StudentList";

vi.mock("../../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("react-redux", () => ({ useSelector: vi.fn() }));
vi.mock("../../components/UI/PremiumDataTable", () => ({
  default: ({ filters }) => <div data-testid="student-table">{filters}</div>,
}));

describe("teacher student scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSelector.mockImplementation((selector) => selector({
      auth: {
        user: { id: "teacher-1", role: "teacher" },
      },
    }));
    API.get.mockResolvedValue({
      data: {
        data: [],
        total: 5,
        activeCount: 5,
        teacherScope: {
          defaultClassId: "class-6a",
          classes: [{ _id: "class-6a", className: "Grade 6", section: "A" }],
        },
      },
    });
  });

  it("defaults to the class-teacher class with a removable My class chip", async () => {
    render(<MemoryRouter><StudentList /></MemoryRouter>);

    const chip = await screen.findByRole("button", { name: "Remove My class filter: Grade 6" });
    expect(chip.textContent).toContain("My class: Grade 6-A");
    await waitFor(() => {
      expect(API.get).toHaveBeenCalledWith("/students", expect.objectContaining({
        params: expect.objectContaining({ classId: "class-6a" }),
      }));
    });
    expect(API.get).not.toHaveBeenCalledWith("/classes", expect.anything());

    fireEvent.click(chip);
    await waitFor(() => {
      const studentListCalls = API.get.mock.calls.filter(([path]) => path === "/students");
      expect(studentListCalls.at(-1)[1].params.classId).toBeUndefined();
    });
  });
});
