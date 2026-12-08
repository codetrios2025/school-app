import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { useSelector } from "react-redux";
import API from "../../services/api";
import Sidebar from "./Sidebar";

vi.mock("../../services/api", () => ({ default: { get: vi.fn() } }));
vi.mock("react-redux", () => ({
  useDispatch: () => vi.fn(),
  useSelector: vi.fn(),
}));

describe("tenant sidebar branding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the saved school name and branch subtitle only for multi-branch organizations", async () => {
    let activeBranchId = "branch-one";
    const identities = [
      { schoolName: "Example School", identityName: "North Branch", branchName: "North Branch", branchCount: 2 },
      { schoolName: "Example School", identityName: "South Branch", branchName: "South Branch", branchCount: 2 },
    ];
    useSelector.mockImplementation((selector) => selector({
      auth: {
        user: { id: "org-admin", role: "admin", roleName: "Org Admin", branchId: activeBranchId, branches: [{ _id: "branch-one" }, { _id: "branch-two" }] },
        permissions: [],
        permissionsStatus: "succeeded",
      },
    }));
    API.get.mockImplementation(() => Promise.resolve({ data: { data: { ...identities.shift(), logoUrl: null } } }));

    const view = render(<MemoryRouter><Sidebar /></MemoryRouter>);
    expect(await screen.findByText("Example School")).toBeTruthy();
    expect(screen.getByText("North Branch")).toBeTruthy();
    expect(screen.queryByText("Platform School")).toBeNull();

    activeBranchId = "branch-two";
    view.rerender(<MemoryRouter><Sidebar /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("South Branch")).toBeTruthy());
  });

  it("does not show Main Campus for a single-branch school", async () => {
    useSelector.mockImplementation((selector) => selector({
      auth: {
        user: { id: "org-admin", role: "admin", roleName: "Org Admin", branchId: "branch-one" },
        permissions: [],
        permissionsStatus: "succeeded",
      },
    }));
    API.get.mockResolvedValue({
      data: {
        data: {
          schoolName: "Single School 6-Dec-2026",
          identityName: "Main Campus",
          branchName: "Main Campus",
          branchCount: 1,
          logoUrl: null,
        },
      },
    });

    render(<MemoryRouter><Sidebar /></MemoryRouter>);

    expect(await screen.findByText("Single School 6-Dec-2026")).toBeTruthy();
    expect(screen.queryByText("Main Campus")).toBeNull();
    await waitFor(() => expect(document.title).toBe("Single School 6-Dec-2026"));
  });

  it("applies the saved name and logo directly from the School Settings event", async () => {
    const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:updated-school-logo"),
    });
    useSelector.mockImplementation((selector) => selector({
      auth: {
        user: { id: "org-admin", role: "admin", roleName: "Org Admin", branchId: "branch-one" },
        permissions: [],
        permissionsStatus: "succeeded",
      },
    }));
    API.get.mockImplementation(async (path) => path === "/school-settings/logo"
      ? { data: new Blob(["logo"], { type: "image/png" }) }
      : { data: { data: { schoolName: "Initial School", branchCount: 1, logoUrl: null } } });

    const view = render(<MemoryRouter><Sidebar /></MemoryRouter>);
    expect(await screen.findByText("Initial School")).toBeTruthy();

    window.dispatchEvent(new CustomEvent("school-branding-updated", {
      detail: {
        schoolName: "Updated School 6-Dec-2026",
        identityName: "Updated School 6-Dec-2026",
        branchName: "Main Campus",
        branchCount: 1,
        logoUrl: "/school-settings/logo",
      },
    }));

    expect(await screen.findByText("Updated School 6-Dec-2026")).toBeTruthy();
    await waitFor(() => expect(view.container.querySelector('img[src="blob:updated-school-logo"]')).toBeTruthy());
    expect(API.get.mock.calls.filter(([path]) => path === "/school-settings/branding")).toHaveLength(1);
    expect(document.title).toBe("Updated School 6-Dec-2026");

    view.unmount();
    if (originalCreateObjectURL) Object.defineProperty(URL, "createObjectURL", originalCreateObjectURL);
    else delete URL.createObjectURL;
  });

  it("loads school branding for a teacher without School Settings permission", async () => {
    useSelector.mockImplementation((selector) => selector({
      auth: {
        user: { id: "teacher", role: "teacher", roleName: "Teacher", branchId: "branch-one" },
        permissions: [],
        permissionsStatus: "succeeded",
      },
    }));
    API.get.mockResolvedValue({
      data: {
        data: {
          schoolName: "Teacher's School",
          branchName: "North Branch",
          branchCount: 1,
          logoUrl: null,
        },
      },
    });

    render(<MemoryRouter><Sidebar /></MemoryRouter>);

    expect(await screen.findByText("Teacher's School")).toBeTruthy();
    expect(API.get).toHaveBeenCalledWith("/school-settings/branding");
  });

  it("shows Certificates and ID Cards in the parent and student portal navigation", async () => {
    API.get.mockResolvedValue({
      data: { data: { identityName: "Parent School", schoolName: "Parent School", logoUrl: null } },
    });
    for (const [role, roleName] of [["parent", "Parent"], ["student", "Student"]]) {
      useSelector.mockImplementation((selector) => selector({
        auth: {
          user: {
            id: role,
            role,
            roleName,
            moduleAvailability: { certificates: true, id_cards: true },
          },
          permissions: [
            { module: "portal", action: "view" },
            { module: "certificates", action: "view" },
            { module: "certificates", action: "create" },
            { module: "id_cards", action: "view" },
          ],
          permissionsStatus: "succeeded",
        },
      }));
      const view = render(<MemoryRouter><Sidebar /></MemoryRouter>);
      expect(await screen.findByRole("link", { name: "Certificates" })).toBeTruthy();
      expect(screen.getByRole("link", { name: "ID Cards" })).toBeTruthy();
      view.unmount();
    }
    expect(API.get).toHaveBeenCalledWith("/portal/identity");
  });

  it("shows and refreshes the pending plan-request count on the platform Subscriptions menu", async () => {
    let count = 3;
    useSelector.mockImplementation((selector) => selector({
      auth: {
        user: { id: "platform-admin", role: "super_admin", roleName: "Super Admin", permissions: ["*"] },
        permissions: [],
        permissionsStatus: "succeeded",
      },
    }));
    API.get.mockImplementation(async (path) => {
      if (path === "/platform/settings") {
        return { data: { data: { platformName: "Platform School", platformLogoUrl: null } } };
      }
      if (path === "/platform/subscriptions/plan-requests/count") {
        return { data: { data: { count } } };
      }
      throw new Error(`Unexpected API request: ${path}`);
    });

    render(<MemoryRouter><Sidebar platform /></MemoryRouter>);

    const subscriptionLink = await screen.findByRole("link", { name: /Subscriptions/i });
    expect(subscriptionLink.textContent).toContain("3");
    expect(screen.getByRole("status", { name: "3 pending plan requests" })).toBeTruthy();

    count = 1;
    fireEvent(window, new Event("plan-requests-updated"));
    await waitFor(() => {
      expect(screen.getByRole("status", { name: "1 pending plan requests" })).toBeTruthy();
    });
  });
});
