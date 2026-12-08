import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import API from "../services/api";
import PublicAdmissionsForm from "./PublicAdmissionsForm";

vi.mock("../services/api", () => ({
  default: { defaults: { baseURL: "http://localhost:5000/api" }, get: vi.fn(), post: vi.fn() },
}));

const school = {
  name: "Example School",
  logoUrl: "",
  phone: "9876543210",
  email: "hello@example.test",
  branch: { id: "branch-1" },
  branches: [{ id: "branch-1", name: "Main" }],
  classes: [{ _id: "class-1", className: "Grade 1", section: "A" }],
};

const renderForm = () => render(
  <MemoryRouter initialEntries={["/apply/example-school"]}>
    <Routes><Route path="/apply/:schoolSlug" element={<PublicAdmissionsForm />} /></Routes>
  </MemoryRouter>,
);

describe("PublicAdmissionsForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    API.get.mockImplementation((path) => path.includes("/captcha")
      ? Promise.resolve({ data: { data: { question: "2 + 3 = ?", token: "captcha-token" } } })
      : Promise.resolve({ data: { data: school } }));
  });

  it("renders standalone form sections, initials, school contacts and a friendly success reference", async () => {
    const user = userEvent.setup();
    API.post.mockResolvedValue({ data: { data: { reference: "AB12CD34" } } });
    renderForm();

    expect(await screen.findByRole("heading", { name: "Example School" })).toBeTruthy();
    expect(screen.getByLabelText("Example School initials").textContent).toBe("ES");
    expect(screen.getByRole("heading", { name: "Child details" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Parent details" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Message" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "hello@example.test" }).getAttribute("href")).toBe("mailto:hello@example.test");

    await user.type(screen.getByLabelText(/Child's full name/), "Asha Patel");
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: "2015-04-03" } });
    await user.selectOptions(screen.getByLabelText(/Class applying for/), "class-1");
    await user.type(screen.getByLabelText(/Parent \/ guardian name/), "Riya Patel");
    await user.type(screen.getByLabelText(/Parent phone/), "9876543210");
    await user.type(screen.getByLabelText(/CAPTCHA: 2 \+ 3 = \?/), "5");
    await user.click(screen.getByRole("button", { name: "Send enquiry" }));

    expect(await screen.findByText("We will contact you soon")).toBeTruthy();
    expect(screen.getByText("AB12CD34")).toBeTruthy();
    expect(API.post).toHaveBeenCalledWith(
      "/admissions/public/example-school/enquiries",
      expect.objectContaining({ childName: "Asha Patel", message: "", captchaAnswer: "5" }),
    );
  });

  it("shows a clear inactive-link screen instead of an API error", async () => {
    API.get.mockRejectedValue({ response: { status: 404, data: { code: "FORM_CLOSED" } } });
    renderForm();

    expect(await screen.findByRole("heading", { name: "Link not active" })).toBeTruthy();
    expect(screen.getByText(/Please contact the school directly/)).toBeTruthy();
    expect(screen.queryByText("FORM_CLOSED")).toBeNull();
  });

  it("loads the public school logo from the API URL and falls back if the image is unavailable", async () => {
    const brandedSchool = {
      ...school,
      logoUrl: "/admissions/public/example-school/logo?branchId=branch-1",
    };
    API.get.mockImplementation((path) => path.includes("/captcha")
      ? Promise.resolve({ data: { data: { question: "2 + 3 = ?", token: "captcha-token" } } })
      : Promise.resolve({ data: { data: brandedSchool } }));
    renderForm();

    const logo = await screen.findByRole("img", { name: "Example School logo" });
    expect(logo.getAttribute("src")).toBe(
      "http://localhost:5000/api/admissions/public/example-school/logo?branchId=branch-1",
    );
    fireEvent.error(logo);
    expect(screen.getByLabelText("Example School initials").textContent).toBe("ES");
  });
});
