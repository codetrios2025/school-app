import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement, useState } from "react";
import { describe, expect, it } from "vitest";
import { EmailInput, EntityNameInput, NameInput, PhoneInput } from "./index";

function Controlled({ Component, label }) {
  const [value, setValue] = useState("");
  return createElement(Component, {
    label,
    value,
    onChange: (event) => setValue(event.target.value),
  });
}

describe("shared contact inputs", () => {
  it("blocks digits in names when typing and pasting", async () => {
    const user = userEvent.setup();
    render(<Controlled Component={NameInput} label="Name" />);
    const input = screen.getByLabelText("Name");

    await user.type(input, "Meera7");
    expect(input.value).toBe("Meera");
    fireEvent.paste(input, { clipboardData: { getData: () => " Patel8" } });
    expect(input.value).toBe("Meera Patel");
  });

  it("allows valid entity names with digits and punctuation while rejecting values without letters", async () => {
    const user = userEvent.setup();
    render(<Controlled Component={EntityNameInput} label="Organization name" />);
    const input = screen.getByLabelText("Organization name");

    await user.type(input, "Single School 6-Dec-2026");
    expect(input.value).toBe("Single School 6-Dec-2026");
    await user.clear(input);
    await user.type(input, "North/South & Co. (2026)@!");
    expect(input.value).toBe("North/South & Co. (2026)");
    await user.clear(input);
    await user.type(input, "12345");
    await user.tab();

    expect(screen.getByText("Name must contain at least one letter.")).toBeTruthy();
  });

  it("accepts only ten digits with an optional +91 prefix", async () => {
    const user = userEvent.setup();
    render(<Controlled Component={PhoneInput} label="Phone" />);
    const input = screen.getByLabelText("Phone");

    await user.type(input, "98765abc43210");
    expect(input.value).toBe("9876543210");
    await user.clear(input);
    await user.type(input, "+919876543210");
    expect(input.value).toBe("+919876543210");
    await user.clear(input);
    await user.type(input, "98765432100");
    expect(input.value).toBe("9876543210");
  });

  it("shows a properly formatted email error after blur", async () => {
    const user = userEvent.setup();
    render(<Controlled Component={EmailInput} label="Email" />);
    const input = screen.getByLabelText("Email");

    await user.type(input, "meera.code@gmaicom");
    await user.tab();

    expect(screen.getByText("Enter a valid email address.")).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });
});
