import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Login from "./Login";

vi.mock("react-redux", () => ({
  useDispatch: () => vi.fn(),
  useSelector: (selector) => selector({ auth: { token: null, user: null } }),
}));

describe("sign-in email validation", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("shows an inline email error on blur", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText("Email address"), "meera.code@gmaicom");
    await user.tab();

    expect(await screen.findByText("Enter a valid email address")).toBeTruthy();
  });

  it("shows an inline email error on submit", async () => {
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "meera.code@gmaicom" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Enter a valid email address")).toBeTruthy();
  });
});
