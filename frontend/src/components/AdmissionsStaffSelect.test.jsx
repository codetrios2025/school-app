import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import AdmissionsStaffSelect from "./AdmissionsStaffSelect";

describe("AdmissionsStaffSelect", () => {
  it("searches by name and shows each person's role", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AdmissionsStaffSelect
          staff={[
            { _id: "officer", name: "Riya Sharma", role: "Admission Officer" },
            { _id: "admin", name: "Aman Verma", role: "Branch Admin" },
          ]}
          value=""
          onChange={() => {}}
        />
      </MemoryRouter>,
    );

    const input = screen.getByRole("combobox", { name: "Assigned staff" });
    await user.click(input);
    const menuPortal = document.body.querySelector(".admissionsStaff__menu-portal");
    expect(window.getComputedStyle(menuPortal).zIndex).toBe("1500");
    await user.type(input, "Riya");
    expect(screen.getByRole("option", { name: /Riya Sharma.*Admission Officer/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Aman Verma.*Branch Admin/ })).toBeNull();
  });

  it("shows the single-assignee hint and Users & Staff link", () => {
    render(
      <MemoryRouter>
        <AdmissionsStaffSelect staff={[{ _id: "me", name: "Riya Sharma", role: "Admission Officer" }]} onChange={() => {}} />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Only you can be assigned\. Add staff with the Admission Officer role/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Users & Staff" }).getAttribute("href")).toBe("/users-staff");
  });
});
