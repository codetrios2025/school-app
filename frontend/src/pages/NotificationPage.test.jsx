import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSelector } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import NotificationPage from "./NotificationPage";

vi.mock("../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn() },
}));
vi.mock("react-redux", () => ({ useSelector: vi.fn() }));

describe("teacher notification audience", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSelector.mockImplementation((selector) => selector({
      auth: { user: { id: "teacher-1", role: "teacher", name: "Amit Choudhary" } },
    }));
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path === "/notifications/classes"
          ? [{ _id: "class-6a", className: "Grade 6", section: "A" }]
          : {
              schoolName: "Teacher's School",
              whatsappNotificationsEnabled: false,
              whatsappConfigured: false,
            },
      },
    }));
  });

  it("loads scoped classes without requiring School Settings permission", async () => {
    render(<MemoryRouter><NotificationPage /></MemoryRouter>);

    const classSelect = await screen.findByLabelText(/Class and section/);
    expect(classSelect.textContent).toContain("Grade 6 - A");
    expect(API.get).toHaveBeenCalledWith("/school-settings/branding");
    expect(API.get).not.toHaveBeenCalledWith("/school-settings");

    fireEvent.change(classSelect, { target: { value: "class-6a" } });
    expect(classSelect.value).toBe("class-6a");
  });
});
