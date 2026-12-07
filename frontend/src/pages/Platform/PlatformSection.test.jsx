import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlatformSection from "./PlatformSection";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
}));

vi.mock("../../services/api", () => ({
  default: {
    get: mocks.get,
    patch: mocks.patch,
  },
}));
vi.mock("react-redux", () => ({
  useDispatch: () => vi.fn(),
  useSelector: (selector) => selector({
    auth: {
      token: "platform-token",
      user: { id: "platform-admin", role: "super_admin", permissions: ["*"] },
    },
  }),
}));
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useLocation: () => ({ key: "platform-subscriptions" }),
    useNavigate: () => vi.fn(),
  };
});
vi.mock("../../features/auth/permissions", () => ({
  usePermission: () => true,
}));
vi.mock("../../components/UI/PremiumDataTable", () => ({
  default: ({ data = [], rowActions }) => (
    <div>
      {data.map((row) => (
        <div key={row._id}>
          <span>{row.organizationId?.name}</span>
          {(rowActions?.moreActions?.(row) || []).map((action) => (
            <button key={action.label} type="button" onClick={() => action.onSelect(row)}>
              {action.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  ),
}));

describe("Platform subscription plan requests", () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.patch.mockReset();
    mocks.get.mockResolvedValue({
      data: {
        data: [{
          _id: "subscription-1",
          organizationId: { name: "Test School" },
          planId: { name: "Standard" },
          status: "active",
          startDate: "2026-01-01",
          endDate: "2027-01-01",
          planChangeRequest: {
            _id: "request-1",
            status: "pending",
            requestedPlanId: { name: "Premium", price: 2500 },
            preferredStartDate: "2027-04-01",
            note: "Need more branches.",
          },
        }],
      },
    });
    mocks.patch.mockResolvedValue({
      data: {
        data: {
          delivery: { email: { sent: true }, notification: { created: true } },
        },
      },
    });
  });

  it("shows a Plan requests tab with approve and reject actions", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <PlatformSection section="subscriptions" />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("tab", { name: /plan requests/i }));
    expect(await screen.findByRole("button", { name: /approve premium/i })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /reject plan request/i }));

    expect(await screen.findByLabelText(/rejection reason/i)).toBeTruthy();
    expect(screen.getByLabelText(/rejection reason/i).required).toBe(true);
    fireEvent.change(screen.getByLabelText(/rejection reason/i), {
      target: { value: "Please revisit next quarter." },
    });
    await user.click(screen.getByRole("button", { name: "Reject request" }));

    await waitFor(() => {
      expect(mocks.patch).toHaveBeenCalledWith(
        "/platform/subscriptions/subscription-1/plan-change-request",
        expect.objectContaining({
          requestId: "request-1",
          action: "reject",
          reason: "Please revisit next quarter.",
        }),
      );
    });

  });

  it("allows Super Admin to set extra branches for one subscription", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <PlatformSection section="subscriptions" />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("button", { name: "Set extra branches" }));
    const extraBranches = await screen.findByLabelText("Extra branches *");
    expect(extraBranches.value).toBe("0");
    fireEvent.change(extraBranches, { target: { value: "2" } });
    await user.click(screen.getByRole("button", { name: "Save branch limit" }));

    await waitFor(() => {
      expect(mocks.patch).toHaveBeenCalledWith(
        "/platform/subscriptions/subscription-1",
        { action: "set_extra_branches", extraBranches: 2 },
      );
    });
  });
});
