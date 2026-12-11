import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cwd } from "node:process";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import API from "../services/api";
import LibraryPage from "./LibraryPage";

const libraryStyles = document.createElement("style");
libraryStyles.textContent = readFileSync(
  resolve(cwd(), "src/pages/LibraryPage.css"),
  "utf8",
);

vi.mock("../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}));
vi.mock("../features/auth/permissions", () => ({
  usePermission: () => true,
}));
vi.mock("../utils/toast.jsx", () => ({
  notify: { success: vi.fn(), error: vi.fn() },
}));

describe("Library reservation management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.head.append(libraryStyles);
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path === "/library/summary"
          ? { issuedToday: 0, dueToday: 0, overdue: 0, finesCollectedThisMonthPaise: 0 }
          : path === "/library/reservations"
            ? [{
              _id: "reservation-1",
              bookId: { title: "The Example Book", author: "A. Writer" },
              heldCopyId: { accessionNumber: "LIB-00001" },
              memberType: "student",
              memberId: "student-1",
              memberName: "Sam Student",
              status: "ready",
              heldUntil: "2026-04-15T00:00:00.000Z",
              createdAt: "2026-04-10T00:00:00.000Z",
            }]
            : path === "/library/members/student/student-1/eligibility"
              ? {
                member: {
                  id: "student-1",
                  memberType: "student",
                  name: "Sam Student",
                  memberNo: "ADM-1",
                  className: "Grade 1 - A",
                  classValue: "Grade 1",
                  section: "A",
                },
                eligible: true,
                errors: [],
                activeLoans: [],
                issuedCount: 0,
                remainingBookLimit: 2,
                outstandingFinePaise: 0,
              }
            : [],
      },
    }));
    API.post.mockResolvedValue({ data: { data: {} } });
    API.put.mockResolvedValue({ data: { data: {} } });
  });

  afterEach(() => {
    libraryStyles.remove();
  });

  it("shows ready holds and issues the held copy to its reserved member", async () => {
    render(
      <MemoryRouter initialEntries={["/library?tab=reservations"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("The Example Book")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "More actions for record" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Issue reserved copy" }));
    expect(await screen.findByText("Eligible to borrow.")).toBeTruthy();
    const issueSubmitButton = (await screen.findAllByRole("button", { name: "Issue book" })).slice(-1)[0];
    expect(issueSubmitButton.disabled).toBe(false);
    fireEvent.click(issueSubmitButton);

    await waitFor(() => expect(API.post).toHaveBeenCalledWith("/library/loans/issue", {
      accessionNumber: "LIB-00001",
      memberType: "student",
      memberId: "student-1",
      reservationId: "reservation-1",
    }));
  });

  it("applies the Library dialog spacing class", async () => {
    render(
      <MemoryRouter initialEntries={["/library?tab=catalog"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    await screen.findAllByRole("button", { name: "Add book" });
    fireEvent.click(screen.getAllByRole("button", { name: "Add book" })[0]);
    await waitFor(() => expect(
      document.querySelector(".premium-dialog-form.library-dialog-form"),
    ).not.toBeNull());

    const form = document.querySelector(".premium-dialog-form.library-dialog-form");
    expect(getComputedStyle(form).rowGap).toBe("16px");
    expect(getComputedStyle(form).columnGap).toBe("16px");
  });

  it("prefills book edits and saves catalog fields through the update endpoint", async () => {
    const book = {
      _id: "book-1",
      title: "Example title",
      author: "A. Writer",
      isbn: "9780000000001",
      publisher: "Example Press",
      edition: "Second",
      language: "English",
      category: "Fiction",
      subject: "Stories",
      pricePaise: 1250,
      rack: "A-2",
      coverUrl: "https://example.test/cover.png",
      description: "An example description",
      referenceOnly: false,
      notForIssue: false,
      available: 1,
      total: 1,
    };
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path === "/library/summary"
          ? { issuedToday: 0, dueToday: 0, overdue: 0, finesCollectedThisMonthPaise: 0 }
          : path === "/library/catalog"
            ? { books: [book], categories: ["Fiction"] }
            : [],
      },
    }));

    render(
      <MemoryRouter initialEntries={["/library?tab=catalog"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Example title")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit Example title" }));
    expect(await screen.findByText("Edit book")).toBeTruthy();
    expect(screen.getByLabelText(/Title/).value).toBe("Example title");
    expect(screen.getByLabelText(/Price/).value).toBe("12.50");
    expect(screen.getByLabelText("Rack / shelf").value).toBe("A-2");
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: "Updated title" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(API.put).toHaveBeenCalledWith(
      "/library/catalog/book-1",
      expect.objectContaining({ title: "Updated title", isbn: "9780000000001" }),
    ));
  });

  it("edits a copy without exposing its accession number as an editable field", async () => {
    const book = {
      _id: "book-1",
      title: "Example title",
      rack: "A-2",
      available: 0,
      total: 1,
    };
    const copy = {
      _id: "copy-1",
      accessionNumber: "LIB-00001",
      condition: "good",
      rack: "A-2",
      status: "available",
    };
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path === "/library/summary"
          ? { issuedToday: 0, dueToday: 0, overdue: 0, finesCollectedThisMonthPaise: 0 }
          : path === "/library/catalog"
            ? { books: [book], categories: [] }
            : path === "/library/catalog/book-1"
              ? { book, copies: [copy], history: [] }
              : [],
      },
    }));

    render(
      <MemoryRouter initialEntries={["/library?tab=catalog"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "View Example title" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit LIB-00001" }));
    expect(screen.getByText("Accession number: LIB-00001 (cannot be changed)")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Rack / shelf"), { target: { value: "B-4" } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "lost" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(API.put).toHaveBeenCalledWith(
      "/library/catalog/book-1/copies/copy-1",
      { condition: "good", rack: "B-4", status: "lost" },
    ));
  });

  it("keeps issued copy status read-only while allowing rack and condition edits", async () => {
    const book = { _id: "book-1", title: "Example title", rack: "A-2", total: 1 };
    const copy = {
      _id: "copy-issued",
      accessionNumber: "LIB-00002",
      condition: "good",
      rack: "A-2",
      status: "issued",
    };
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path === "/library/summary"
          ? { issuedToday: 0, dueToday: 0, overdue: 0, finesCollectedThisMonthPaise: 0 }
          : path === "/library/catalog"
            ? { books: [book], categories: [] }
            : path === "/library/catalog/book-1"
              ? { book, copies: [copy], history: [] }
              : [],
      },
    }));

    render(
      <MemoryRouter initialEntries={["/library?tab=catalog"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "View Example title" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit LIB-00002" }));
    expect(screen.getByText(/Issued or reserved status cannot be changed here/)).toBeTruthy();
    expect(screen.queryByLabelText("Status")).toBeNull();
    fireEvent.change(screen.getByLabelText("Rack / shelf"), { target: { value: "B-5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(API.put).toHaveBeenCalledWith(
      "/library/catalog/book-1/copies/copy-issued",
      { condition: "good", rack: "B-5" },
    ));
  });

  it("offers adding copies to the existing title when an ISBN duplicate is rejected", async () => {
    const existingBook = { _id: "existing-book", title: "Existing title", rack: "C-1" };
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path === "/library/summary"
          ? { issuedToday: 0, dueToday: 0, overdue: 0, finesCollectedThisMonthPaise: 0 }
          : path === "/library/catalog"
            ? { books: [], categories: [] }
            : path === "/library/catalog/existing-book"
              ? { book: existingBook, copies: [], history: [] }
              : [],
      },
    }));
    API.post.mockRejectedValueOnce({
      response: {
        data: {
          code: "DUPLICATE_ISBN",
          message: "A book with this ISBN already exists.",
          existingBook,
        },
      },
    });

    render(
      <MemoryRouter initialEntries={["/library?tab=catalog"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click((await screen.findAllByRole("button", { name: "Add book" }))[0]);
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: "Duplicate title" } });
    fireEvent.change(screen.getByLabelText("ISBN"), { target: { value: "9780000000002" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Add book" }).slice(-1)[0]);

    fireEvent.click(await screen.findByRole("button", { name: "Add copies to existing title" }));
    expect(await screen.findByText("Existing title")).toBeTruthy();
    fireEvent.click((await screen.findAllByRole("button", { name: "Add copies" })).slice(-1)[0]);

    await waitFor(() => expect(API.post).toHaveBeenCalledWith(
      "/library/catalog/existing-book/copies",
      { count: 1, condition: "good" },
    ));
  });

  it("asks for confirmation before withdrawing a title from the catalog", async () => {
    const book = {
      _id: "book-1",
      title: "Withdrawn title",
      available: 2,
      total: 2,
    };
    API.get.mockImplementation((path) => Promise.resolve({
      data: {
        data: path === "/library/summary"
          ? { issuedToday: 0, dueToday: 0, overdue: 0, finesCollectedThisMonthPaise: 0 }
          : path === "/library/catalog"
            ? { books: [book], categories: [] }
            : [],
      },
    }));

    render(
      <MemoryRouter initialEntries={["/library?tab=catalog"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "More actions for Withdrawn title" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Withdraw" }));
    expect(await screen.findByText(/Catalog and transaction history are retained/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));

    await waitFor(() => expect(API.post).toHaveBeenCalledWith("/library/catalog/book-1/withdraw"));
  });

  it("uses the dependent student selectors, eligibility preview, and available-copy search to issue", async () => {
    const candidate = {
      id: "student-1",
      memberType: "student",
      name: "Sam Student",
      memberNo: "ADM-100",
      className: "Grade 1",
      section: "A",
    };
    const eligibleMember = {
      member: {
        ...candidate,
        classValue: "Grade 1",
        className: "Grade 1 - A",
      },
      eligible: true,
      errors: [],
      activeLoans: [],
      issuedCount: 0,
      limit: 2,
      remainingBookLimit: 2,
      outstandingFinePaise: 0,
      maxUnpaidFinePaise: 50000,
    };
    const availableCopy = {
      _id: "copy-1",
      accessionNumber: "LIB-00001",
      bookId: { title: "Example book", author: "A. Writer" },
    };
    API.get.mockImplementation((path) => {
      const data = path === "/library/summary"
        ? { issuedToday: 0, dueToday: 0, overdue: 0, finesCollectedThisMonthPaise: 0 }
        : path === "/library/members/classes"
          ? ["Grade 1"]
          : path === "/library/members/sections"
            ? ["A"]
            : path === "/library/members"
              ? [candidate]
              : path === "/library/members/student/student-1/eligibility"
                ? eligibleMember
                : path === "/library/issue-copies"
                  ? [availableCopy]
                  : [];
      return Promise.resolve({ data: { data } });
    });

    render(
      <MemoryRouter initialEntries={["/library?tab=circulation"]}>
        <LibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click((await screen.findAllByRole("button", { name: "Issue a book" }))[0]);
    fireEvent.change(document.querySelector(".premium-dialog select"), { target: { value: "student" } });
    await waitFor(() => expect(document.querySelectorAll(".premium-dialog select")[1].disabled).toBe(false));
    expect(document.querySelectorAll(".premium-dialog select")[2].disabled).toBe(true);

    fireEvent.change(document.querySelectorAll(".premium-dialog select")[1], { target: { value: "Grade 1" } });
    await waitFor(() => expect(document.querySelectorAll(".premium-dialog select")[2].disabled).toBe(false));
    fireEvent.change(document.querySelectorAll(".premium-dialog select")[2], { target: { value: "A" } });
    fireEvent.change(screen.getByLabelText(/Find student/), { target: { value: "Sam" } });
    fireEvent.click(await screen.findByRole("button", { name: /Sam Student/ }));

    expect(await screen.findByText("Eligible to borrow.")).toBeTruthy();
    expect(screen.getByText("Limit left: 2")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Search available copies by title/), {
      target: { value: "Example" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Select copy LIB-00001" }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Issue book" })).slice(-1)[0]);

    await waitFor(() => expect(API.post).toHaveBeenCalledWith(
      "/library/loans/issue",
      expect.objectContaining({
        accessionNumber: "LIB-00001",
        memberType: "student",
        memberId: "student-1",
      }),
    ));
    expect(API.get).toHaveBeenCalledWith("/library/members/sections", {
      params: { className: "Grade 1" },
    });
    expect(API.get).toHaveBeenCalledWith("/library/members", {
      params: { q: "Sam", memberType: "student", className: "Grade 1", section: "A" },
    });
  });
});
