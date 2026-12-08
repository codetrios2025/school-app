import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSelector } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import CommunicationPage from "./CommunicationPage";

vi.mock("../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock("react-redux", () => ({ useSelector: vi.fn() }));

describe("Communication page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSelector.mockImplementation((selector) => selector({
      auth: { user: { role: "admin", roleName: "Org Admin" } },
    }));
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path.endsWith("/quota")
          ? { sms: { used: 2, limit: 50 }, whatsapp: { used: 1, limit: 30 } }
          : path.endsWith("/alerts")
            ? []
            : [],
      },
    }));
  });

  it("loads the requested tabs and organization message usage", async () => {
    render(<MemoryRouter><CommunicationPage /></MemoryRouter>);

    expect(await screen.findByRole("heading", { name: "Communication" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Announcements" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Compose" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Provider Settings" })).toBeTruthy();
    await waitFor(() => expect(screen.getByText("2 / 50")).toBeTruthy());

    fireEvent.click(screen.getByRole("tab", { name: "Compose" }));
    expect(await screen.findByLabelText(/Title/)).toBeTruthy();
    expect(API.get).toHaveBeenCalledWith("/communication/templates");
  });

  it("does not expose provider controls to teachers", async () => {
    useSelector.mockImplementation((selector) => selector({
      auth: { user: { role: "teacher", roleName: "Teacher" } },
    }));
    render(<MemoryRouter><CommunicationPage /></MemoryRouter>);

    expect(await screen.findByRole("heading", { name: "Communication" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Provider Settings" })).toBeNull();
  });

  it("uses the human-readable staff enquiry alert name", async () => {
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path.endsWith("/quota")
          ? { sms: { used: 0, limit: 50 }, whatsapp: { used: 0, limit: 30 } }
          : path.endsWith("/alerts")
            ? [{ key: "admission_enquiry_received_staff", enabled: true, channels: ["inApp"], body: "A new enquiry arrived." }]
            : [],
      },
    }));
    render(<MemoryRouter><CommunicationPage /></MemoryRouter>);
    await screen.findByRole("heading", { name: "Communication" });
    fireEvent.click(screen.getByRole("tab", { name: "Alert Settings" }));

    expect(await screen.findByRole("heading", { name: "New enquiry received (staff)" })).toBeTruthy();
  });

  it("shows helpful empty states and retries a failed initial load", async () => {
    API.get.mockRejectedValueOnce({
      response: { data: { message: "Unable to load message templates. Please retry." } },
    });
    render(<MemoryRouter><CommunicationPage /></MemoryRouter>);

    expect(await screen.findByText("Unable to load message templates. Please retry.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    fireEvent.click(screen.getByRole("tab", { name: "Templates" }));
    expect(await screen.findByText("No message templates yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Alert Settings" }));
    expect(await screen.findByText("No alert settings yet")).toBeTruthy();
    expect(API.get.mock.calls.length).toBeGreaterThanOrEqual(14);
  });
});
