import { useCallback, useEffect, useState } from "react";
import { FiBookOpen, FiRefreshCw } from "react-icons/fi";
import API from "../services/api";
import {
  DateCell,
  PageHeader,
  PremiumDataTable,
  PrimaryButton,
  SecondaryButton,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
} from "../components/UI";
import { PersonCell } from "../components/UI/tableTemplates";
import { notify } from "../utils/toast.jsx";

const dataOf = (response) => response?.data?.data;
const errorText = (error) => error?.response?.data?.message || "Unable to load My Library.";
const isOpenLoan = (loan) => loan.status === "issued";
const isActiveReservation = (reservation) => ["queued", "ready"].includes(reservation.status);
const ordinal = (value) => {
  const number = Number(value) || 1;
  const suffix = number % 100 >= 11 && number % 100 <= 13
    ? "th"
    : ({ 1: "st", 2: "nd", 3: "rd" }[number % 10] || "th");
  return `${number}${suffix}`;
};

export default function MyLibraryPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState({ members: [], loans: [], fines: [], reservations: [], catalog: [] });
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [language, setLanguage] = useState("");
  const [availability, setAvailability] = useState("all");
  const [activeTab, setActiveTab] = useState("browse");
  const [savingBook, setSavingBook] = useState("");
  const [cancellingReservation, setCancellingReservation] = useState("");

  const load = useCallback(async (term = search) => {
    setLoading(true);
    setError("");
    try {
      const response = await API.get("/library/my", { params: term ? { search: term } : {} });
      const result = dataOf(response) || {};
      setData({
        members: result.members || [],
        loans: result.loans || [],
        fines: result.fines || [],
        reservations: result.reservations || [],
        catalog: result.catalog || [],
      });
      setSelectedMemberId((current) =>
        result.members?.some((member) => String(member.memberId) === current)
          ? current
          : String(result.members?.find((member) => member.eligible !== false)?.memberId || result.members?.[0]?.memberId || ""),
      );
    } catch (requestError) {
      const message = errorText(requestError);
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = window.setTimeout(() => load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selectedMember = data.members.find((member) => String(member.memberId) === selectedMemberId);
  const loans = selectedMember
    ? data.loans.filter((loan) => String(loan.memberId) === selectedMemberId && loan.memberType === selectedMember.memberType)
    : data.loans;
  const fines = selectedMember
    ? data.fines.filter((fine) => String(fine.memberId) === selectedMemberId && fine.memberType === selectedMember.memberType)
    : data.fines;
  const reservations = selectedMember
    ? data.reservations.filter((reservation) => String(reservation.memberId) === selectedMemberId && reservation.memberType === selectedMember.memberType)
    : data.reservations;
  const activeLoans = loans.filter(isOpenLoan);
  const activeReservations = reservations.filter(isActiveReservation);
  const heldBookIds = new Set(activeLoans.map((loan) => String(loan.bookId?._id || loan.bookId)));
  const reservedBookIds = new Set(activeReservations.map((reservation) => String(reservation.bookId?._id || reservation.bookId)));

  const reserve = useCallback(async (book) => {
    if (!selectedMember || selectedMember.eligible === false) {
      notify.error("Only active members can reserve Library books.");
      return;
    }
    setSavingBook(String(book._id));
    try {
      const response = await API.post("/library/my/reservations", {
        bookId: book._id,
        memberType: selectedMember.memberType,
        memberId: selectedMember.memberId,
      });
      const queuePosition = dataOf(response)?.queuePosition || 1;
      notify.success(`You are ${ordinal(queuePosition)} in line.`);
      await load();
    } catch (requestError) {
      notify.error(requestError?.response?.data?.message || "Unable to reserve this book.");
    } finally {
      setSavingBook("");
    }
  }, [selectedMember, load]);

  const cancelReservation = useCallback(async (reservation) => {
    setCancellingReservation(String(reservation._id));
    try {
      await API.delete(`/library/my/reservations/${reservation._id}`);
      notify.success("Reservation cancelled.");
      await load();
    } catch (requestError) {
      notify.error(requestError?.response?.data?.message || "Unable to cancel this reservation.");
    } finally {
      setCancellingReservation("");
    }
  }, [load]);

  const loanColumns = [
    { field: "bookId.title", header: "Book", body: (loan) => <PersonCell name={loan.bookId?.title} subtext={loan.copyId?.accessionNumber} /> },
    { field: "issuedAt", header: "Issued", body: (loan) => <DateCell value={loan.issuedAt} /> },
    { field: "dueAt", header: "Due date", body: (loan) => <DateCell value={loan.dueAt} /> },
    { field: "status", header: "Status", body: (loan) => <StatusBadge>{loan.status}</StatusBadge> },
  ];
  const reservationColumns = [
    { field: "bookId.title", header: "Book", body: (reservation) => <PersonCell name={reservation.bookId?.title} subtext={reservation.heldCopyId?.accessionNumber || ""} /> },
    {
      field: "status",
      header: "Status",
      body: (reservation) => reservation.status === "ready"
        ? <span className="text-sm font-medium text-success">Ready for pick-up until <DateCell value={reservation.heldUntil} /></span>
        : <StatusBadge>{reservation.status}</StatusBadge>,
    },
    { field: "createdAt", header: "Requested", body: (reservation) => <DateCell value={reservation.createdAt} /> },
    {
      field: "actions",
      header: "",
      body: (reservation) => isActiveReservation(reservation) && (
        <SecondaryButton
          disabled={cancellingReservation === String(reservation._id)}
          onClick={() => cancelReservation(reservation)}
        >
          {cancellingReservation === String(reservation._id) ? "Cancelling..." : "Cancel"}
        </SecondaryButton>
      ),
    },
  ];
  const catalogColumns = [
    { field: "title", header: "Book", body: (book) => <PersonCell name={book.title} subtext={book.author || book.category} /> },
    {
      field: "available",
      header: "Availability",
      body: (book) => (
        <div className="flex flex-col items-start gap-1">
          <span>Available {book.available || 0} of {book.total || 0}</span>
          <StatusBadge>{book.available ? "Available" : "Unavailable"}</StatusBadge>
        </div>
      ),
    },
    { field: "category", header: "Category" },
    {
      field: "actions",
      header: "",
      body: (book) => {
        return book.canReserve ? (
          <PrimaryButton disabled={book.isReserving} onClick={() => reserve(book)}>
            {book.isReserving ? "Reserving..." : "Reserve"}
          </PrimaryButton>
        ) : null;
      },
    },
  ];
  const categories = [...new Set(data.catalog.map((book) => book.category).filter(Boolean))].sort();
  const languages = [...new Set(data.catalog.map((book) => book.language).filter(Boolean))].sort();
  const filteredCatalog = data.catalog.filter((book) => {
    if (category && book.category !== category) return false;
    if (language && book.language !== language) return false;
    if (availability === "available" && !book.available) return false;
    if (availability === "unavailable" && book.available) return false;
    return true;
  });
  const visibleCatalog = filteredCatalog.map((book) => {
    const bookId = String(book._id);
    return {
      ...book,
      canReserve: book.available === 0
        && selectedMember?.eligible !== false
        && !heldBookIds.has(bookId)
        && !reservedBookIds.has(bookId),
      isReserving: savingBook === bookId,
    };
  });
  const tabs = [
    { label: "Browse books", value: "browse" },
    { label: "My books", value: "books" },
    { label: "Reservations", value: "reservations" },
    { label: "Fines", value: "fines" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Library"
        description="Review borrowed books, due dates, fines, and branch catalog availability."
        breadcrumbs={["Portal", "My Library"]}
        actions={<SecondaryButton onClick={() => load()} icon={<FiRefreshCw aria-hidden="true" />}>Refresh</SecondaryButton>}
      />
      {data.members.length > 1 && (
        <div className="max-w-sm">
          <Select
            label={selectedMember?.memberType === "student" ? "Child account" : "Library account"}
            value={selectedMemberId}
            onChange={(event) => setSelectedMemberId(event.target.value)}
          >
            {data.members.map((member) => (
              <option key={`${member.memberType}-${member.memberId}`} value={member.memberId}>
                {member.name}{member.memberNo ? ` · ${member.memberNo}` : ""}
              </option>
            ))}
          </Select>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Books issued" value={activeLoans.length} icon={<FiBookOpen />} />
        <StatCard label="Overdue" value={activeLoans.filter((loan) => new Date(loan.dueAt) < new Date()).length} />
        <StatCard
          label="Fines due"
          value={`₹${(fines.filter((fine) => ["unpaid", "invoiced"].includes(fine.status))
            .reduce((total, fine) => total + (fine.amountPaise || 0), 0) / 100).toFixed(2)}`}
        />
        <StatCard label="Reservations" value={activeReservations.length} />
      </div>
      <Tabs tabs={tabs} value={activeTab} onChange={setActiveTab} />

      {activeTab === "browse" && (
        <>
          <p className="text-sm text-muted">Reserve a title when all copies are issued. We will hold the next returned copy for you.</p>
          <PremiumDataTable
            title="Browse books"
            columns={catalogColumns}
            data={visibleCatalog}
            loading={loading}
            error={error}
            onRetry={() => load()}
            hideExport
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search title, author, ISBN"
            filters={(
              <>
                <Select aria-label="Filter by category" label="" value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="">All categories</option>
                  {categories.map((item) => <option key={item} value={item}>{item}</option>)}
                </Select>
                <Select aria-label="Filter by language" label="" value={language} onChange={(event) => setLanguage(event.target.value)}>
                  <option value="">All languages</option>
                  {languages.map((item) => <option key={item} value={item}>{item}</option>)}
                </Select>
                <Select aria-label="Filter by availability" label="" value={availability} onChange={(event) => setAvailability(event.target.value)}>
                  <option value="all">All availability</option>
                  <option value="available">Available</option>
                  <option value="unavailable">Unavailable</option>
                </Select>
              </>
            )}
            emptyTitle="No matching books"
            emptyMessage="Try another search or filter."
          />
        </>
      )}

      {activeTab === "books" && (
        <PremiumDataTable
          title="My books"
          subtitle="Current loans and returned-book history."
          columns={loanColumns}
          data={loans}
          loading={loading}
          error={error}
          onRetry={() => load()}
          hideExport
          searchPlaceholder="Search loan history"
          globalFilterFields={["bookId.title", "copyId.accessionNumber", "status"]}
          emptyTitle="No Library history"
          emptyMessage="Borrowed books and returned items will appear here."
        />
      )}

      {activeTab === "reservations" && (
        <PremiumDataTable
          title="Reservations"
          columns={reservationColumns}
          data={reservations}
          loading={loading}
          hideExport
          emptyTitle="No reservations"
          emptyMessage="Titles you reserve will appear here."
        />
      )}

      {activeTab === "fines" && (
        <PremiumDataTable
          title="Library fines"
          columns={[
            { field: "reason", header: "Reason" },
            { field: "amountPaise", header: "Amount", body: (fine) => `₹${((fine.amountPaise || 0) / 100).toFixed(2)}` },
            { field: "status", header: "Status", body: (fine) => <StatusBadge>{fine.status}</StatusBadge> },
            { field: "createdAt", header: "Date", body: (fine) => <DateCell value={fine.createdAt} /> },
          ]}
          data={fines}
          loading={loading}
          hideExport
          emptyTitle="No Library fines"
          emptyMessage="Any fines on your Library account will appear here."
        />
      )}
      {selectedMember?.eligible === false && (
        <p className="text-sm text-muted">This account is inactive and cannot borrow or reserve books.</p>
      )}
    </div>
  );
}
