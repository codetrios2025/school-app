import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TenantAdminPage from "./TenantAdminPage";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  remove: vi.fn(),
  navigate: vi.fn(),
  canRequestPlanChange: true,
}));

vi.mock("../services/api", () => ({
  default: {
    get: mocks.get,
    post: mocks.post,
    patch: mocks.patch,
    put: mocks.put,
    delete: mocks.remove,
  },
}));
vi.mock("react-redux", () => ({
  useDispatch: () => vi.fn(),
  useSelector: (selector) => selector({
    auth: {
      user: { id: "org-admin", role: "admin", roleName: "Org Admin", organizationId: "org-1" },
    },
  }),
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock("../features/auth/permissions", () => ({
  usePermission: (module, action) =>
    (module === "support_tickets" && ["view", "create", "edit"].includes(action)) ||
    (module === "subscription" && action === "create" && mocks.canRequestPlanChange),
}));

describe("Org Admin support page", () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.navigate.mockReset();
    mocks.get.mockResolvedValue({ data: { data: [] } });
  });

  it("shows a New Ticket action and opens the ticket form", async () => {
    const user = userEvent.setup();
    render(<TenantAdminPage page="support" />);

    const newTicketButton = await screen.findByRole("button", { name: /new ticket/i });
    expect(newTicketButton.isConnected).toBe(true);
    await user.click(newTicketButton);

    expect((await screen.findByRole("heading", { name: "Raise a support ticket" })).isConnected).toBe(true);
    expect(screen.getByLabelText(/subject/i).isConnected).toBe(true);
    expect(screen.getByLabelText(/category/i).isConnected).toBe(true);
    expect(screen.getByLabelText(/priority/i).isConnected).toBe(true);
  });
});

describe("Org Admin My Subscription plan changes", () => {
  const subscription = (planChangeRequest = null) => ({
    _id: "subscription-1",
    status: "active",
    planId: {
      _id: "plan-current",
      name: "Standard",
      price: 1000,
      currency: "INR",
      billingCycle: "monthly",
      limits: { branches: 1, students: 100, teachers: 10, storageGb: 5 },
      includedModules: ["students"],
    },
    usage: { branches: 1, students: 10, teachers: 2, storageGb: 1 },
    limits: { branches: 1, students: 100, teachers: 10, storageGb: 5 },
    invoices: [],
    planChangeRequest,
  });

  beforeEach(() => {
    mocks.get.mockReset();
    mocks.post.mockReset();
    mocks.navigate.mockReset();
    mocks.canRequestPlanChange = true;
    mocks.get.mockImplementation(async (url) => {
      if (url === "/subscriptions/mine") return { data: { data: subscription() } };
      if (url === "/subscriptions/plans") return { data: { data: [] } };
      return { data: { data: [] } };
    });
    mocks.post.mockResolvedValue({ data: { data: {} } });
  });

  it("shows the latest request decision and blocks a second pending request", async () => {
    mocks.get.mockImplementation(async (url) => {
      if (url === "/subscriptions/mine") {
        return {
          data: {
            data: subscription({
              status: "pending",
              requestedPlanId: { name: "Premium" },
              createdAt: "2026-12-01T00:00:00.000Z",
              preferredStartDate: "2027-04-01",
              reason: "",
            }),
          },
        };
      }
      return { data: { data: [] } };
    });

    render(<TenantAdminPage page="subscription" />);

    expect(await screen.findByText("Pending")).toBeTruthy();
    expect(await screen.findByText("Requested plan: Premium")).toBeTruthy();
    expect(screen.getByText(/Requested on:/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Request pending" }).disabled).toBe(true);
  });

  it("shows the request action to an Org Admin on Trial even before create permission resolves", async () => {
    mocks.canRequestPlanChange = false;
    mocks.get.mockImplementation(async (url) => {
      if (url === "/subscriptions/mine") {
        return { data: { data: { ...subscription(), status: "trial" } } };
      }
      return { data: { data: [] } };
    });

    render(<TenantAdminPage page="subscription" />);

    expect(await screen.findByRole("button", { name: "Request plan change" })).toBeTruthy();
  });

  it("shows a rejected plan request and its reason", async () => {
    mocks.get.mockImplementation(async (url) => {
      if (url === "/subscriptions/mine") {
        return {
          data: {
            data: subscription({
              status: "rejected",
              requestedPlanId: { name: "Premium" },
              preferredStartDate: "2027-04-01",
              reason: "Please revisit next quarter.",
            }),
          },
        };
      }
      return { data: { data: [] } };
    });

    render(<TenantAdminPage page="subscription" />);

    expect(await screen.findByText("Rejected")).toBeTruthy();
    expect(await screen.findByText("Requested plan: Premium")).toBeTruthy();
    expect(screen.getByText("Platform response: Please revisit next quarter.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Request plan change" }).disabled).toBe(false);
  });

  it("requests a selected plan with a preferred start date", async () => {
    const user = userEvent.setup();
    mocks.get.mockImplementation(async (url) => {
      if (url === "/subscriptions/mine") return { data: { data: subscription() } };
      if (url === "/subscriptions/plans") {
        return {
          data: {
            data: [
              { _id: "plan-current", name: "Standard", price: 1000, billingCycle: "monthly", limits: {} },
              { _id: "plan-premium", name: "Premium", price: 2500, currency: "INR", billingCycle: "yearly", limits: { branches: 5, students: 1000, teachers: 100, storageGb: 50 }, includedModules: ["students", "fees"] },
            ],
          },
        };
      }
      return { data: { data: [] } };
    });

    render(<TenantAdminPage page="subscription" />);
    await user.click(await screen.findByRole("button", { name: "Request plan change" }));
    expect(await screen.findByRole("heading", { name: "Request a plan change" })).toBeTruthy();

    const planSelect = screen.getByLabelText(/requested plan/i);
    expect(planSelect.querySelector('option[value="plan-current"]')).toBeNull();
    await user.selectOptions(planSelect, "plan-premium");
    expect(planSelect.value).toBe("plan-premium");
    expect(planSelect.querySelector('option[value="plan-premium"]').textContent).toMatch(/5 branches.*1,?000 students.*100 teachers.*50 GB/i);
    expect(await screen.findByText("fees")).toBeTruthy();
    await user.type(screen.getByRole("dialog").querySelector('input[type="date"]'), "2027-04-01");
    await user.click(screen.getByRole("button", { name: "Send request" }));

    expect(mocks.post).toHaveBeenCalledWith("/subscriptions/request-plan-change", {
      planId: "plan-premium",
      preferredStartDate: "2027-04-01",
      note: "",
    });
  });

  it("navigates to Support without opening a ticket form", async () => {
    const user = userEvent.setup();
    render(<TenantAdminPage page="subscription" />);

    await user.click(await screen.findByRole("button", { name: "Need help? Open Support" }));
    expect(mocks.navigate).toHaveBeenCalledWith("/support");
    expect(screen.queryByRole("heading", { name: "Contact the platform team" })).toBeNull();
  });
});
