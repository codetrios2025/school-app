import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import NotificationDropdown from "./NotificationDropdown";
import API from "../../services/api";

const { dispatch, navigate } = vi.hoisted(() => ({
  dispatch: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock("react-redux", () => ({
  useDispatch: () => dispatch,
  useSelector: (selector) => selector({
    auth: { user: { id: "student-1", role: "student", userType: "tenant" } },
    notification: {
      count: 1,
      list: [{
        _id: "notice-1",
        category: "assignment",
        title: "Classwork due",
        message: "Complete the worksheet.",
        link: "/portal/assignments",
        isRead: false,
        createdAt: "2026-01-01T10:00:00.000Z",
      }],
    },
  }),
}));
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useNavigate: () => navigate };
});
vi.mock("../../services/api", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("../../utils/toast.jsx", () => ({
  notify: { error: vi.fn() },
}));

describe("NotificationDropdown", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    API.get.mockResolvedValue({
      data: { data: [], unreadCount: 1 },
    });
    API.put.mockResolvedValue({ data: { success: true } });
  });

  it("marks an unread notification as read before following its link", async () => {
    render(<MemoryRouter><NotificationDropdown /></MemoryRouter>);

    const item = await screen.findByRole("button", { name: /Classwork due/ });
    fireEvent.click(item);

    await waitFor(() => {
      expect(API.put).toHaveBeenCalledWith("/notifications/my/notice-1/read");
      expect(navigate).toHaveBeenCalledWith("/portal/assignments");
    });
  });

  it("marks all as read and opens the universal tenant inbox", async () => {
    render(<MemoryRouter><NotificationDropdown /></MemoryRouter>);

    fireEvent.click(await screen.findByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(API.put).toHaveBeenCalledWith("/notifications/my/read-all"));

    fireEvent.click(screen.getByRole("button", { name: "View all" }));
    expect(navigate).toHaveBeenCalledWith("/notification-inbox");
  });
});
