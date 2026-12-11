import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import { notify } from "../utils/toast.jsx";
import MyLibraryPage from "./MyLibraryPage";

vi.mock("../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));
vi.mock("../utils/toast.jsx", () => ({
  notify: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("../features/auth/permissions", () => ({
  usePermission: () => true,
}));

describe("My Library portal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    API.get.mockResolvedValue({
      data: {
        data: {
          members: [
            { memberType: "student", memberId: "child-1", name: "Alex Student", eligible: true },
            { memberType: "student", memberId: "child-2", name: "Jamie Student", eligible: true },
          ],
          loans: [{
            _id: "loan-1",
            memberType: "student",
            memberId: "child-2",
            status: "issued",
            dueAt: "2099-01-01",
            bookId: { _id: "held-book", title: "Already borrowed" },
          }],
          reservations: [],
          fines: [],
          catalog: [
            { _id: "available-book", title: "Available title", author: "A. Writer", available: 2, total: 3, category: "Fiction", language: "English" },
            { _id: "reserve-book", title: "Waitlisted title", author: "B. Writer", available: 0, total: 1, category: "Fiction", language: "English" },
            { _id: "held-book", title: "Already borrowed", author: "C. Writer", available: 0, total: 1, category: "Fiction", language: "English" },
          ],
        },
      },
    });
    API.post.mockResolvedValue({
      data: { data: { reservation: { _id: "reservation-1" }, queuePosition: 2 } },
    });
    API.delete.mockResolvedValue({ data: { data: {} } });
  });

  it("defaults to Browse books and reserves on behalf of the selected child with queue feedback", async () => {
    render(
      <MemoryRouter>
        <MyLibraryPage />
      </MemoryRouter>,
    );

    expect((await screen.findByRole("tab", { name: "Browse books" })).getAttribute("aria-selected")).toBe("true");
    const childSwitcher = await screen.findByLabelText("Child account");
    fireEvent.change(childSwitcher, { target: { value: "child-2" } });
    expect(await screen.findByText("Available 2 of 3")).toBeTruthy();
    const heldBookRow = screen.getByRole("row", { name: /Already borrowed/ });
    expect(within(heldBookRow).queryByRole("button", { name: "Reserve", exact: true })).toBeNull();

    fireEvent.change(childSwitcher, { target: { value: "child-1" } });
    const waitlistedBookRow = screen.getByRole("row", { name: /Waitlisted title/ });
    fireEvent.click(within(waitlistedBookRow).getByRole("button", { name: "Reserve", exact: true }));

    await waitFor(() => expect(API.post).toHaveBeenCalledWith("/library/my/reservations", {
      bookId: "reserve-book",
      memberType: "student",
      memberId: "child-1",
    }));
    expect(notify.success).toHaveBeenCalledWith("You are 2nd in line.");
  });

  it("shows Reservations and cancels an active reservation", async () => {
    API.get.mockResolvedValue({
      data: {
        data: {
          members: [{ memberType: "teacher", memberId: "teacher-1", name: "Taylor Teacher", eligible: true }],
          loans: [],
          fines: [],
          catalog: [],
          reservations: [{
            _id: "reservation-1",
            memberType: "teacher",
            memberId: "teacher-1",
            status: "queued",
            createdAt: "2026-03-01T00:00:00.000Z",
            bookId: { title: "Reserved title" },
          }],
        },
      },
    });

    render(
      <MemoryRouter>
        <MyLibraryPage />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("tab", { name: "Reservations" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(API.delete).toHaveBeenCalledWith("/library/my/reservations/reservation-1"));
    expect(notify.success).toHaveBeenCalledWith("Reservation cancelled.");
  });
});
