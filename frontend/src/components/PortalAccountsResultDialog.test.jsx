import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PortalAccountsResultDialog from "./PortalAccountsResultDialog";

describe("portal credentials dialog", () => {
  it("shows only the standard single close button", () => {
    render(
      <PortalAccountsResultDialog
        visible
        onHide={() => {}}
        result={{ credentials: [], results: [] }}
      />,
    );

    expect(screen.getAllByRole("button", { name: /close/i })).toHaveLength(1);
  });
});
