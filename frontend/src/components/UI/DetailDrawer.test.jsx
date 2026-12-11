import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cwd } from "node:process";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import DetailDrawer from "./DetailDrawer";

const drawerStyles = document.createElement("style");
drawerStyles.textContent = readFileSync(
  resolve(cwd(), "src/components/UI/DetailDrawer.css"),
  "utf8",
);
document.head.append(drawerStyles);

afterEach(() => {
  drawerStyles.remove();
});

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
    expect(getComputedStyle(document.querySelector(".detail-drawer .p-sidebar-header")).padding).toBe("20px 24px");
    expect(getComputedStyle(document.querySelector(".detail-drawer__body")).padding).toBe("24px");
    expect(getComputedStyle(document.querySelector(".detail-drawer__body")).overflowY).toBe("auto");
    expect(getComputedStyle(document.querySelector(".detail-drawer__footer")).padding).toBe("16px 24px");
    expect(getComputedStyle(document.querySelector(".detail-drawer__footer")).gap).toBe("12px");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(onHide).toHaveBeenCalledTimes(1));
  });
});
