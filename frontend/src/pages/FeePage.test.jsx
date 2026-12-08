import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSelector } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import FeePage from "./FeePage";

vi.mock("../services/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("react-redux", () => ({ useSelector: vi.fn() }));

describe("fee concessions page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSelector.mockImplementation((selector) => selector({
      auth: {
        user: { role: "admin", roleName: "Org Admin" },
        permissionsStatus: "succeeded",
        permissions: [
          { module: "fees", action: "view" },
          { module: "fees", action: "create" },
          { module: "fees", action: "edit" },
          { module: "classes", action: "view" },
          { module: "audit_log", action: "view" },
        ],
      },
      academicYear: {
        selectedYearId: "year-1",
        years: [{ _id: "year-1", name: "2026-27", status: "active" }],
      },
    }));
    API.get.mockImplementation(() => Promise.resolve({
      data: { data: [], totalPages: 1 },
    }));
  });

  it("shows the concession tab and the requested discount guidance", async () => {
    render(<MemoryRouter><FeePage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("tab", { name: "Concessions" }));

    expect(await screen.findByText("Student concessions")).toBeTruthy();
    expect(screen.getByText("A concession is a discount for a student (for example sibling discount).")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add concession/ })).toBeTruthy();
    await waitFor(() => expect(API.get).toHaveBeenCalledWith("/fees/concessions"));
  });

  it("opens invoice history for an authorized fee administrator", async () => {
    API.get.mockImplementation((path) => Promise.resolve({
      data: { data: path === "/fees" ? [{
        _id: "fee-1",
        title: "Tuition",
        dueDate: "2026-09-01",
        academicYear: "2026-27",
        amount: 100,
        paidAmount: 0,
        balance: 100,
        currency: "USD",
        status: "pending",
        payments: [],
        paymentSubmissions: [],
        studentId: { userId: { name: "Student One" }, classId: { className: "Grade 1", section: "A" } },
      }] : [], totalPages: 1 },
    }));
    render(<MemoryRouter><FeePage /></MemoryRouter>);

    fireEvent.click(await screen.findByRole("button", { name: "Invoice details / history" }));
    fireEvent.click(screen.getByRole("tab", { name: "History" }));

    await waitFor(() => expect(API.get).toHaveBeenCalledWith("/data-management/audit/record/Fee/fee-1"));
    expect(await screen.findByText("Record history")).toBeTruthy();
  });

  it("shows application-linked invoices with applicant and class details", async () => {
    API.get.mockImplementation((path) => Promise.resolve({
      data: { data: path === "/fees" ? [{
        _id: "application-fee-1",
        title: "Registration fee",
        dueDate: "2026-09-01",
        academicYear: "2026-27",
        amount: 250,
        paidAmount: 0,
        balance: 250,
        currency: "INR",
        status: "pending",
        payments: [],
        paymentSubmissions: [],
        applicationId: {
          childName: "Prospective Student",
          classApplyingFor: { className: "Grade 2", section: "B" },
        },
      }] : [], totalPages: 1 },
    }));
    render(<MemoryRouter><FeePage /></MemoryRouter>);

    expect(await screen.findByText("Prospective Student")).toBeTruthy();
    expect(screen.getByText("Applicant · Grade 2 - B")).toBeTruthy();
  });
});
