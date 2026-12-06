import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import SchoolSettingsPage from "./SchoolSettingsPage";
import Sidebar from "../layouts/Sidebar/Sidebar";

vi.mock("../services/api", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("../features/auth/permissions", async (importOriginal) => ({
  ...(await importOriginal()),
  usePermission: () => true,
}));
vi.mock("../utils/toast.jsx", () => ({
  notify: {
    error: vi.fn(),
    promise: (promise) => promise,
  },
}));
vi.mock("react-redux", () => ({
  useDispatch: () => vi.fn(),
  useSelector: (selector) => selector({
    auth: {
      user: { id: "org-admin", role: "admin", roleName: "Org Admin", branchId: "branch-one" },
      permissions: [],
      permissionsStatus: "succeeded",
    },
  }),
}));

const savedSettings = (schoolName) => ({
  schoolName,
  identityName: schoolName,
  branchName: "Main Campus",
  branchCount: 1,
  logoUrl: null,
  whatsappNotificationsEnabled: false,
});

describe("School Settings sidebar synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates the sidebar immediately after save and reads the saved name after remount", async () => {
    const user = userEvent.setup();
    let persisted = savedSettings("Single School 6-Dec-2026");
    API.get.mockImplementation(async (path) => {
      if (path === "/school-settings" || path === "/school-settings/branding") {
        return { data: { data: persisted } };
      }
      throw new Error(`Unexpected GET ${path}`);
    });
    API.put.mockImplementation(async (_path, payload) => {
      persisted = {
        ...persisted,
        schoolName: payload.get("schoolName"),
        identityName: payload.get("schoolName"),
      };
      return { data: { data: persisted } };
    });

    const view = render(
      <MemoryRouter>
        <Sidebar />
        <SchoolSettingsPage />
      </MemoryRouter>,
    );

    const schoolName = await screen.findByRole("textbox", { name: /School name/ });
    expect(schoolName.value).toBe("Single School 6-Dec-2026");
    expect(screen.getByText("Single School 6-Dec-2026")).toBeTruthy();
    expect(screen.queryByText("Main Campus")).toBeNull();
    const initialSettingsReads = API.get.mock.calls.filter(([path]) => path === "/school-settings").length;

    await user.clear(schoolName);
    await user.type(schoolName, "Updated School 6-Dec-2026");
    await user.click(screen.getByRole("button", { name: "Save school settings" }));

    expect(await screen.findByText("Updated School 6-Dec-2026")).toBeTruthy();
    expect(API.get.mock.calls.filter(([path]) => path === "/school-settings")).toHaveLength(initialSettingsReads);
    expect(document.title).toBe("Updated School 6-Dec-2026");
    expect(screen.queryByText("Main Campus")).toBeNull();

    view.unmount();
    render(<MemoryRouter><Sidebar /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText("Updated School 6-Dec-2026")).toBeTruthy());
    expect(screen.queryByText("Main Campus")).toBeNull();
    expect(document.title).toBe("Updated School 6-Dec-2026");
  });
});
