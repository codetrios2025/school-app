import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NotificationBell from "./NotificationBell";
import API from "../../services/api";
import notificationReducer from "../../features/notification/notificationSlice";

const { socketOn, socketOff } = vi.hoisted(() => ({
  socketOn: vi.fn(),
  socketOff: vi.fn(),
}));
vi.mock("../../socket", () => ({
  default: { on: socketOn, off: socketOff },
}));
vi.mock("../../services/api", () => ({ default: { get: vi.fn() } }));
vi.mock("../../utils/toast.jsx", () => ({
  notify: { error: vi.fn() },
}));

describe("NotificationBell", () => {
  let store;

  beforeEach(() => {
    vi.clearAllMocks();
    store = configureStore({
      reducer: {
        auth: (state = { user: { id: "user-1" } }) => state,
        notification: notificationReducer,
      },
    });
    API.get.mockResolvedValue({ data: { unreadCount: 3, data: [] } });
  });

  it("loads the unread count and refreshes on focus and every 60 seconds", async () => {
    const intervalSpy = vi.spyOn(window, "setInterval");
    render(
      <Provider store={store}>
        <NotificationBell onClick={vi.fn()} />
      </Provider>,
    );

    await waitFor(() => expect(API.get).toHaveBeenCalledWith("/notifications/my"));
    expect(await screen.findByRole("button", { name: "Notifications, 3 unread" })).toBeTruthy();
    expect(intervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000);

    fireEvent.focus(window);
    await waitFor(() => expect(API.get).toHaveBeenCalledTimes(2));
    intervalSpy.mockRestore();
  });
});
