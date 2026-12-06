import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ConfirmPopup from "./ConfirmPopup";

describe("ConfirmPopup", () => {
  it("renders a normal-width cancel button and a disabled danger delete button while loading", () => {
    render(
      <ConfirmPopup
        visible
        onHide={() => {}}
        header="Delete record?"
        acceptLabel="Delete"
        accept={() => {}}
        acceptLoading
      />,
    );
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const deleteButton = screen.getByRole("button", { name: "Delete" });

    expect(cancel.classList.contains("premium-confirm-cancel")).toBe(true);
    expect(deleteButton.classList.contains("premium-confirm-danger")).toBe(true);
    expect(deleteButton.disabled).toBe(true);
  });
});
