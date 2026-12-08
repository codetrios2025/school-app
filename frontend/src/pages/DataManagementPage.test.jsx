import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useSelector } from "react-redux";
import { beforeEach, describe, expect, it, vi } from "vitest";
import API from "../services/api";
import DataManagementPage from "./DataManagementPage";

vi.mock("../services/api", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("react-redux", () => ({
  useSelector: vi.fn(),
}));

describe("school data management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSelector.mockImplementation((selector) => selector({
      auth: { user: { roleName: "Org Admin" } },
    }));
    API.get.mockImplementation((endpoint) => Promise.resolve({
      data: { data: endpoint.endsWith("/retention") ? { retentionMonths: 12 } : [{
        _id: "audit-1",
        actorName: "Amit",
        actorRole: "Org Admin",
        action: "update",
        module: "students",
        entityType: "Student",
        entityId: "student-1",
        summary: "Updated Student",
        createdAt: "2026-12-01T10:00:00.000Z",
        before: { name: "Old" },
        after: { name: "New" },
      }] },
    }));
  });

  it("loads the scoped audit log and opens before/after details", async () => {
    render(<DataManagementPage initialTab="audit" />);

    expect(await screen.findByText("Updated Student")).toBeTruthy();
    expect(API.get).toHaveBeenCalledWith("/data-management/audit", { params: {} });
    fireEvent.click(screen.getByRole("button", { name: "View Student" }));
    expect(await screen.findByText("Before")).toBeTruthy();
    expect(screen.getByText("After")).toBeTruthy();
    expect(screen.getByText(/"Old"/)).toBeTruthy();
    expect(screen.getByText(/"New"/)).toBeTruthy();
  });

  it("queues a filtered dataset export through the background job endpoint", async () => {
    API.get.mockImplementation((endpoint) => Promise.resolve({
      data: { data: endpoint.endsWith("/retention") ? { retentionMonths: 12 } : [] },
    }));
    API.post.mockResolvedValue({ data: { data: { _id: "job-1", status: "queued" } } });
    render(<DataManagementPage initialTab="exports" />);

    fireEvent.click((await screen.findAllByRole("button", { name: "New export" }))[0]);
    fireEvent.change(screen.getByLabelText("Dataset"), { target: { value: "fees" } });
    fireEvent.change(screen.getByLabelText("Format"), { target: { value: "xlsx" } });
    fireEvent.click(screen.getByRole("button", { name: "Queue export" }));

    await waitFor(() => expect(API.post).toHaveBeenCalledWith("/data-management/exports", {
      dataset: "fees",
      format: "xlsx",
      branchId: undefined,
      academicYearId: undefined,
      classId: undefined,
    }));
  });

  it("applies audit filters only after Apply is clicked", async () => {
    render(<DataManagementPage initialTab="audit" />);
    expect(await screen.findByText("Updated Student")).toBeTruthy();
    vi.clearAllMocks();

    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "finance" } });
    expect(API.get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() => expect(API.get).toHaveBeenCalledWith(
      "/data-management/audit",
      { params: { search: "finance" } },
    ));
  });

  it("shows restore controls only to an organization administrator", async () => {
    API.get.mockImplementation((endpoint) => Promise.resolve({
      data: { data: endpoint.endsWith("/jobs") ? [{
        _id: "backup-1",
        kind: "backup",
        status: "ready",
        filePath: "private/backup.zip",
        fileName: "backup.zip",
        fileSize: 1024,
        createdAt: "2026-12-01T10:00:00.000Z",
      }] : [] },
    }));
    useSelector.mockImplementation((selector) => selector({
      auth: { user: { roleName: "Branch Admin" } },
    }));
    render(<DataManagementPage initialTab="backups" />);

    expect(await screen.findByRole("button", { name: "Download" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Preview / Restore" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });
});
