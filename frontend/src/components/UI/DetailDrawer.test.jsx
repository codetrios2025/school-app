import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import DetailDrawer from "./DetailDrawer";

describe("DetailDrawer", () => {
  it("uses a single close control, shows status and closes on Escape", async () => {
    const onHide = vi.fn();
    render(
      <MemoryRouter>
        <DetailDrawer
          visible
          onHide={onHide}
          title="Asha Patel"
          status="Applied"
          ariaLabel="enquiry details"
          actions={<button type="button">Continue</button>}
        >
          <p>Enquiry body</p>
        </DetailDrawer>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Asha Patel" })).toBeTruthy();
    expect(screen.getByText("Applied")).toBeTruthy();
    expect(document.querySelector(".detail-drawer__heading")).not.toBeNull();
    expect(screen.getAllByRole("button", { name: "Close enquiry details" })).toHaveLength(1);
    expect(document.querySelector(".p-sidebar-mask")).not.toBeNull();
    expect(document.querySelector(".detail-drawer__footer")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(onHide).toHaveBeenCalledTimes(1));
  });
});
