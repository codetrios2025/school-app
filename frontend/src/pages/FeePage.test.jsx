import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSelector } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import FeePage from "./FeePage";

vi.mock("../services/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("react-redux", () => ({ useSelector: vi.fn() }));

describe("fee concessions page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSelector.mockImplementation((selector) => selector({
      auth: {
        user: { role: "admin", roleName: "Org Admin" },
        permissionsStatus: "succeeded",
        permissions: [
          { module: "fees", action: "view" },
          { module: "fees", action: "create" },
          { module: "fees", action: "edit" },
          { module: "classes", action: "view" },
        ],
      },
      academicYear: {
        selectedYearId: "year-1",
        years: [{ _id: "year-1", name: "2026-27", status: "active" }],
      },
    }));
    API.get.mockImplementation((path) => Promise.resolve({
      data: { data: [], totalPages: 1 },
    }));
  });

  it("shows the concession tab and the requested discount guidance", async () => {
    render(<MemoryRouter><FeePage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("tab", { name: "Concessions" }));

    expect(await screen.findByText("Student concessions")).toBeTruthy();
    expect(screen.getByText("A concession is a discount for a student (for example sibling discount).")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add concession/ })).toBeTruthy();
    await waitFor(() => expect(API.get).toHaveBeenCalledWith("/fees/concessions"));
  });
});
