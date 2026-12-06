import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import API from "../services/api";
import ClassSubjectsDialog from "./ClassSubjectsDialog";

vi.mock("../services/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("../utils/toast.jsx", () => ({
  notify: { error: vi.fn(), success: vi.fn() },
}));

describe("ClassSubjectsDialog teacher options", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    API.get.mockImplementation(async (path) => {
      if (path === "/classes/class-1/subjects") return { data: { data: [] } };
      if (path === "/subjects") return { data: { data: [{ _id: "subject-1", name: "Math" }] } };
      if (path === "/teachers") {
        return { data: { data: [{ _id: "teacher-1", name: "Teacher without subject profile" }] } };
      }
      throw new Error(`Unexpected GET ${path}`);
    });
  });

  it("offers active teachers without filtering by legacy profile subject IDs", async () => {
    const user = userEvent.setup();
    render(
      <ClassSubjectsDialog
        schoolClass={{ _id: "class-1", className: "Class 6", section: "A" }}
        onClose={vi.fn()}
      />,
    );

    await user.selectOptions(await screen.findByRole("combobox", { name: /Subject/ }), "subject-1");

    expect(await screen.findByRole("option", { name: "Teacher without subject profile" })).toBeTruthy();
    expect(API.get).toHaveBeenCalledWith("/teachers", {
      params: { page: 1, limit: 100, status: "active" },
    });
  });
});
