import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  FiBookOpen,
  FiDownload,
  FiRefreshCw,
  FiTag,
} from "react-icons/fi";
import API from "../services/api";
import {
  DateCell,
  ConfirmPopup,
  DetailDrawer,
  FormDialog,
  Input,
  PageHeader,
  PremiumDataTable,
  PrimaryButton,
  SecondaryButton,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
} from "../components/UI";
import { CurrencyCell, PersonCell } from "../components/UI/tableTemplates";
import { notify } from "../utils/toast.jsx";
import "./LibraryPage.css";

const TABS = [
  { value: "catalog", label: "Catalog" },
  { value: "circulation", label: "Circulation" },
  { value: "reservations", label: "Reservations" },
  { value: "fines", label: "Fines" },
  { value: "stocktake", label: "Stocktake" },
  { value: "reports", label: "Reports" },
  { value: "settings", label: "Settings" },
];
const REPORTS = [
  ["issued_returned", "Issued and returned"],
  ["overdue", "Overdue"],
  ["most_borrowed", "Most borrowed"],
  ["top_members", "Top members"],
  ["stock", "Stock register"],
  ["lost_damaged", "Lost and damaged"],
  ["fines", "Fines collected and waived"],
  ["pending", "Pending books"],
];
const emptyBook = {
  title: "", author: "", isbn: "", publisher: "", edition: "", language: "",
  category: "", subject: "", price: "", rack: "", coverUrl: "", description: "",
  copyCount: "1", condition: "good", referenceOnly: false, notForIssue: false,
};
const emptyMemberRules = {
  student: { maxBooks: 2, loanDays: 14, renewalCount: 1, renewalDays: 7 },
  teacher: { maxBooks: 10, loanDays: 60, renewalCount: 2, renewalDays: 30 },
  staff: { maxBooks: 5, loanDays: 30, renewalCount: 2, renewalDays: 14 },
};
const dataOf = (response) => response?.data?.data;
const errorText = (error, fallback) => error?.response?.data?.message || fallback;
const money = (paise) => `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const download = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
};
const csvRows = (text) => {
  const lines = String(text || "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error("Choose a CSV with a header row and at least one book.");
  const parseLine = (line) => {
    const values = [];
    let value = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (character === '"' && line[index + 1] === '"' && quoted) {
        value += '"';
        index += 1;
      } else if (character === '"') quoted = !quoted;
      else if (character === "," && !quoted) {
        values.push(value.trim());
        value = "";
      } else value += character;
    }
    values.push(value.trim());
    return values;
  };
  const headers = parseLine(lines[0]).map((header) => header.toLowerCase().replace(/[\s-]+/g, ""));
  return lines.slice(1).map((line) => Object.fromEntries(
    parseLine(line).map((value, index) => [headers[index], value]),
  )).map((row) => ({
    title: row.title || "",
    author: row.author || "",
    isbn: row.isbn || "",
    publisher: row.publisher || "",
    edition: row.edition || "",
    language: row.language || "",
    category: row.category || "",
    subject: row.subject || "",
    price: row.price || "",
    rack: row.rack || row.shelf || "",
    copyCount: row.copycount || "1",
  }));
};

export default function LibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedTab = TABS.some((tab) => tab.value === searchParams.get("tab"))
    ? searchParams.get("tab")
    : "catalog";
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [availability, setAvailability] = useState("");
  const [books, setBooks] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loans, setLoans] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [fines, setFines] = useState([]);
  const [settings, setSettings] = useState({ memberRules: emptyMemberRules });
  const [summary, setSummary] = useState({});
  const [report, setReport] = useState("issued_returned");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [reportRows, setReportRows] = useState([]);
  const [stocktakes, setStocktakes] = useState([]);
  const [activeStocktake, setActiveStocktake] = useState(null);
  const [stocktakeScan, setStocktakeScan] = useState("");
  const [stocktakeResult, setStocktakeResult] = useState(null);
  const [detail, setDetail] = useState(null);
  const [selectedCopies, setSelectedCopies] = useState([]);
  const [bookDialog, setBookDialog] = useState(false);
  const [bookForm, setBookForm] = useState(emptyBook);
  const [editingBookId, setEditingBookId] = useState("");
  const [duplicateTitle, setDuplicateTitle] = useState(null);
  const [importDialog, setImportDialog] = useState(false);
  const [importRows, setImportRows] = useState([]);
  const [importPreview, setImportPreview] = useState([]);
  const [copyDialog, setCopyDialog] = useState(false);
  const [copyCount, setCopyCount] = useState("1");
  const [copyEditTarget, setCopyEditTarget] = useState(null);
  const [copyForm, setCopyForm] = useState({ condition: "good", rack: "", status: "available" });
  const [withdrawTarget, setWithdrawTarget] = useState(null);
  const [issueDialog, setIssueDialog] = useState(false);
  const [returnTarget, setReturnTarget] = useState(null);
  const [returnForm, setReturnForm] = useState({ returnType: "return", reason: "", collectCash: false, invoiceFine: false });
  const [issueSearch, setIssueSearch] = useState("");
  const [members, setMembers] = useState([]);
  const [issueClasses, setIssueClasses] = useState([]);
  const [issueClassName, setIssueClassName] = useState("");
  const [issueSections, setIssueSections] = useState([]);
  const [issueSection, setIssueSection] = useState("");
  const [selectedIssueMember, setSelectedIssueMember] = useState(null);
  const [selectedMemberPhotoUrl, setSelectedMemberPhotoUrl] = useState("");
  const [memberEligibility, setMemberEligibility] = useState(null);
  const [memberLookupLoading, setMemberLookupLoading] = useState(false);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);
  const [bookSearch, setBookSearch] = useState("");
  const [issueCopies, setIssueCopies] = useState([]);
  const [copyLookupLoading, setCopyLookupLoading] = useState(false);
  const [selectedIssueCopy, setSelectedIssueCopy] = useState(null);
  const [bulkDialog, setBulkDialog] = useState(false);
  const [bulkSearch, setBulkSearch] = useState("");
  const [bulkMembers, setBulkMembers] = useState([]);
  const [bulkMember, setBulkMember] = useState(null);
  const [issueForm, setIssueForm] = useState({ accessionNumber: "", memberType: "", memberId: "" });
  const [settingsDialog, setSettingsDialog] = useState(false);
  const [settingsForm, setSettingsForm] = useState(settings);
  const [waiveTarget, setWaiveTarget] = useState(null);
  const [waiveReason, setWaiveReason] = useState("");
  const [saving, setSaving] = useState(false);
  const memberLookupSequence = useRef(0);
  const eligibilitySequence = useRef(0);
  const sectionLookupSequence = useRef(0);
  const classLookupSequence = useRef(0);
  const copyLookupSequence = useRef(0);

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    if (!selectedIssueMember?.hasPhoto) return undefined;
    const photoPath = selectedIssueMember.memberType === "student"
      ? `/students/${selectedIssueMember.id}/files/photo`
      : selectedIssueMember.memberType === "teacher"
        ? `/teachers/${selectedIssueMember.id}/photo`
        : "";
    if (!photoPath) return undefined;
    API.get(photoPath, { responseType: "blob" })
      .then((response) => {
        objectUrl = URL.createObjectURL(response.data);
        if (active) setSelectedMemberPhotoUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => {
        if (active) setSelectedMemberPhotoUrl("");
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedIssueMember]);

  const loadSummary = useCallback(async () => {
    const response = await API.get("/library/summary");
    setSummary(dataOf(response) || {});
  }, []);

  const loadPage = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      await loadSummary();
      if (selectedTab === "catalog") {
        const response = await API.get("/library/catalog", {
          params: {
            ...(search ? { search } : {}),
            ...(category ? { category } : {}),
            ...(availability ? { availability } : {}),
          },
        });
        const result = dataOf(response) || {};
        setBooks(result.books || []);
        setCategories(result.categories || []);
      } else if (selectedTab === "circulation") {
        const response = await API.get("/library/loans");
        setLoans(dataOf(response) || []);
      } else if (selectedTab === "reservations") {
        const response = await API.get("/library/reservations");
        setReservations(dataOf(response) || []);
      } else if (selectedTab === "fines") {
        const response = await API.get("/library/fines");
        setFines(dataOf(response) || []);
      } else if (selectedTab === "reports") {
        const response = await API.get("/library/reports", {
          params: { report, ...(reportFrom ? { from: reportFrom } : {}), ...(reportTo ? { to: reportTo } : {}) },
        });
        setReportRows(dataOf(response) || []);
      } else if (selectedTab === "stocktake") {
        const response = await API.get("/library/stocktake");
        setStocktakes(dataOf(response) || []);
      } else if (selectedTab === "settings") {
        const response = await API.get("/library/settings");
        const result = dataOf(response) || {};
        setSettings(result);
        setSettingsForm(result);
      }
    } catch (requestError) {
      const message = errorText(requestError, "Unable to load Library records.");
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [availability, category, loadSummary, report, reportFrom, reportTo, search, selectedTab]);

  useEffect(() => {
    const timer = window.setTimeout(loadPage, 0);
    return () => window.clearTimeout(timer);
  }, [loadPage]);

  const setTab = (next) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", next);
    params.delete("book");
    setSearchParams(params);
    setDetail(null);
  };

  const openBook = useCallback(async (row) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", "catalog");
    params.set("book", row._id);
    setSearchParams(params);
    try {
      const response = await API.get(`/library/catalog/${row._id}`);
      setDetail(dataOf(response));
      setSelectedCopies([]);
      return true;
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to load book details."));
      return false;
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const bookId = searchParams.get("book");
    if (!bookId || detail?.book?._id === bookId) return;
    let active = true;
    API.get(`/library/catalog/${bookId}`)
      .then((response) => { if (active) setDetail(dataOf(response)); })
      .catch((requestError) => { if (active) notify.error(errorText(requestError, "Unable to restore book details.")); });
    return () => { active = false; };
  }, [detail?.book?._id, searchParams]);

  const closeDetail = () => {
    const params = new URLSearchParams(searchParams);
    params.delete("book");
    setSearchParams(params);
    setDetail(null);
  };

  const startAddBook = () => {
    setEditingBookId("");
    setBookForm(emptyBook);
    setDuplicateTitle(null);
    setBookDialog(true);
  };

  const startEditBook = (row) => {
    setEditingBookId(row._id);
    setDuplicateTitle(null);
    setBookForm({
      ...emptyBook,
      title: row.title || "",
      author: row.author || "",
      isbn: row.isbn || "",
      publisher: row.publisher || "",
      edition: row.edition || "",
      language: row.language || "",
      category: row.category || "",
      subject: row.subject || "",
      price: (Number(row.pricePaise || 0) / 100).toFixed(2),
      rack: row.rack || "",
      coverUrl: row.coverUrl || "",
      description: row.description || "",
      referenceOnly: Boolean(row.referenceOnly),
      notForIssue: Boolean(row.notForIssue),
    });
    setBookDialog(true);
  };

  const saveBook = async () => {
    setSaving(true);
    try {
      const payload = {
        ...bookForm,
        copyCount: Number(bookForm.copyCount),
        price: bookForm.price || "0",
      };
      if (editingBookId) {
        await API.put(`/library/catalog/${editingBookId}`, payload);
        notify.success("Book details updated.");
      } else {
        await API.post("/library/catalog", payload);
        notify.success("Book added to the catalog.");
      }
      setBookDialog(false);
      setBookForm(emptyBook);
      setEditingBookId("");
      setDuplicateTitle(null);
      await loadPage();
      return true;
    } catch (requestError) {
      const responseData = requestError?.response?.data;
      if (responseData?.code === "DUPLICATE_ISBN" && responseData.existingBook) {
        setDuplicateTitle(responseData.existingBook);
      }
      notify.error(errorText(
        requestError,
        editingBookId ? "Unable to update this book." : "Unable to add this book.",
      ));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const addCopies = async () => {
    if (!detail?.book) return false;
    setSaving(true);
    try {
      await API.post(`/library/catalog/${detail.book._id}/copies`, { count: Number(copyCount), condition: "good" });
      notify.success("Copies added.");
      setCopyDialog(false);
      await openBook(detail.book);
      await loadPage();
      return true;
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to add copies."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const addCopiesFromCatalog = async (row) => {
    if (await openBook(row)) {
      setCopyCount("1");
      setCopyDialog(true);
    }
  };

  const printLabels = async () => {
    try {
      const response = await API.post("/library/catalog/copies/labels.pdf", { copyIds: selectedCopies.map((copy) => copy._id) }, { responseType: "blob" });
      download(response.data, "library-labels.pdf");
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to create copy labels."));
    }
  };

  const printBookLabels = async (row) => {
    try {
      const response = await API.get(`/library/catalog/${row._id}`);
      const bookDetail = dataOf(response);
      if (!bookDetail?.copies?.length) {
        notify.error("This title has no copies to print labels for.");
        return;
      }
      const labels = await API.post(
        "/library/catalog/copies/labels.pdf",
        { copyIds: bookDetail.copies.map((copy) => copy._id) },
        { responseType: "blob" },
      );
      download(labels.data, "library-labels.pdf");
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to create copy labels."));
    }
  };

  const editCopy = (copy) => {
    setCopyEditTarget(copy);
    setCopyForm({
      condition: copy.condition || "good",
      rack: copy.rack || detail?.book?.rack || "",
      status: ["available", "damaged", "withdrawn", "lost"].includes(copy.status)
        ? copy.status
        : "available",
    });
  };

  const saveCopy = async () => {
    if (!detail?.book || !copyEditTarget) return false;
    setSaving(true);
    try {
      const payload = {
        condition: copyForm.condition,
        rack: copyForm.rack,
        ...( ["issued", "reserved"].includes(copyEditTarget.status)
          ? {}
          : { status: copyForm.status }),
      };
      await API.put(
        `/library/catalog/${detail.book._id}/copies/${copyEditTarget._id}`,
        payload,
      );
      notify.success("Copy details updated.");
      setCopyEditTarget(null);
      await openBook(detail.book);
      await loadPage();
      return true;
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to update this copy."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const withdrawBook = async () => {
    if (!withdrawTarget) return;
    setSaving(true);
    try {
      await API.post(`/library/catalog/${withdrawTarget._id}/withdraw`);
      notify.success("Title withdrawn. Its catalog and issue history are retained.");
      const withdrawn = withdrawTarget;
      setWithdrawTarget(null);
      await loadPage();
      if (detail?.book?._id === withdrawn._id) await openBook(withdrawn);
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to withdraw this title."));
    } finally {
      setSaving(false);
    }
  };

  const addDuplicateCopies = async () => {
    if (!duplicateTitle) return;
    setBookDialog(false);
    const opened = await openBook(duplicateTitle);
    if (opened) {
      setCopyCount(bookForm.copyCount || "1");
      setCopyDialog(true);
    }
    setDuplicateTitle(null);
  };

  const resetIssueMemberSelection = () => {
    memberLookupSequence.current += 1;
    eligibilitySequence.current += 1;
    sectionLookupSequence.current += 1;
    classLookupSequence.current += 1;
    copyLookupSequence.current += 1;
    setMembers([]);
    setIssueClasses([]);
    setIssueClassName("");
    setIssueSections([]);
    setIssueSection("");
    setIssueSearch("");
    setSelectedIssueMember(null);
    setSelectedMemberPhotoUrl("");
    setMemberEligibility(null);
    setEligibilityLoading(false);
    setMemberLookupLoading(false);
    setCopyLookupLoading(false);
  };

  const openIssueDialog = () => {
    resetIssueMemberSelection();
    setIssueForm({ accessionNumber: "", memberType: "", memberId: "" });
    setBookSearch("");
    setIssueCopies([]);
    setSelectedIssueCopy(null);
    setIssueDialog(true);
  };

  const closeIssueDialog = () => {
    setIssueDialog(false);
    resetIssueMemberSelection();
    setIssueForm({ accessionNumber: "", memberType: "", memberId: "" });
    setBookSearch("");
    setIssueCopies([]);
    setSelectedIssueCopy(null);
  };

  const loadIssueClasses = async () => {
    const requestId = ++classLookupSequence.current;
    try {
      const response = await API.get("/library/members/classes");
      const result = dataOf(response) || [];
      if (requestId === classLookupSequence.current) setIssueClasses(result);
      return result;
    } catch (requestError) {
      if (requestId === classLookupSequence.current) {
        notify.error(errorText(requestError, "Unable to load active student classes."));
      }
      return [];
    }
  };

  const loadIssueSections = async (className) => {
    const requestId = ++sectionLookupSequence.current;
    if (!className) {
      setIssueSections([]);
      return [];
    }
    try {
      const response = await API.get("/library/members/sections", { params: { className } });
      const result = dataOf(response) || [];
      if (requestId === sectionLookupSequence.current) setIssueSections(result);
      return result;
    } catch (requestError) {
      if (requestId === sectionLookupSequence.current) {
        notify.error(errorText(requestError, "Unable to load sections for this class."));
      }
      return [];
    }
  };

  const changeIssueMemberType = async (memberType) => {
    memberLookupSequence.current += 1;
    eligibilitySequence.current += 1;
    sectionLookupSequence.current += 1;
    classLookupSequence.current += 1;
    copyLookupSequence.current += 1;
    setMembers([]);
    setIssueSearch("");
    setIssueClassName("");
    setIssueSection("");
    setIssueSections([]);
    setSelectedIssueMember(null);
    setSelectedMemberPhotoUrl("");
    setMemberEligibility(null);
    setMemberLookupLoading(false);
    setEligibilityLoading(false);
    setCopyLookupLoading(false);
    setBookSearch("");
    setIssueCopies([]);
    setSelectedIssueCopy(null);
    setIssueForm((current) => ({ ...current, accessionNumber: "", memberType, memberId: "", reservationId: "" }));
    setIssueClasses([]);
    if (memberType === "student") await loadIssueClasses();
  };

  const changeIssueClass = async (className) => {
    memberLookupSequence.current += 1;
    eligibilitySequence.current += 1;
    copyLookupSequence.current += 1;
    setIssueClassName(className);
    setIssueSection("");
    setIssueSearch("");
    setMembers([]);
    setSelectedIssueMember(null);
    setSelectedMemberPhotoUrl("");
    setMemberEligibility(null);
    setMemberLookupLoading(false);
    setEligibilityLoading(false);
    setCopyLookupLoading(false);
    setIssueForm((current) => ({ ...current, memberId: "", accessionNumber: "", reservationId: "" }));
    setSelectedIssueCopy(null);
    setIssueCopies([]);
    setBookSearch("");
    await loadIssueSections(className);
  };

  const changeIssueSection = (section) => {
    memberLookupSequence.current += 1;
    eligibilitySequence.current += 1;
    copyLookupSequence.current += 1;
    setIssueSection(section);
    setIssueSearch("");
    setMembers([]);
    setSelectedIssueMember(null);
    setSelectedMemberPhotoUrl("");
    setMemberEligibility(null);
    setMemberLookupLoading(false);
    setEligibilityLoading(false);
    setCopyLookupLoading(false);
    setIssueForm((current) => ({ ...current, memberId: "", accessionNumber: "", reservationId: "" }));
    setSelectedIssueCopy(null);
    setIssueCopies([]);
    setBookSearch("");
  };

  const searchMembers = async (value) => {
    setIssueSearch(value);
    const requestId = ++memberLookupSequence.current;
    if (value.trim().length < 2) {
      setMembers([]);
      setMemberLookupLoading(false);
      return;
    }
    const memberType = issueForm.memberType;
    if (!memberType || (memberType === "student" && (!issueClassName || !issueSection))) {
      setMembers([]);
      return;
    }
    setMemberLookupLoading(true);
    try {
      const params = {
        q: value.trim(),
        memberType,
        ...(memberType === "student" ? { className: issueClassName, section: issueSection } : {}),
      };
      const response = await API.get("/library/members", { params });
      if (requestId === memberLookupSequence.current) setMembers(dataOf(response) || []);
    } catch (requestError) {
      if (requestId === memberLookupSequence.current) {
        notify.error(errorText(requestError, "Unable to search active members."));
      }
    } finally {
      if (requestId === memberLookupSequence.current) setMemberLookupLoading(false);
    }
  };

  const selectIssueMember = async (candidate) => {
    const requestId = ++eligibilitySequence.current;
    memberLookupSequence.current += 1;
    setMembers([]);
    setSelectedIssueMember(candidate);
    setSelectedMemberPhotoUrl("");
    setMemberEligibility(null);
    setEligibilityLoading(true);
    setIssueForm((current) => ({
      ...current,
      memberType: candidate.memberType,
      memberId: candidate.id,
    }));
    try {
      const response = await API.get(
        `/library/members/${candidate.memberType}/${candidate.id}/eligibility`,
      );
      const result = dataOf(response);
      if (!result?.member) throw new Error("Member eligibility details were not returned.");
      if (requestId !== eligibilitySequence.current) return;
      setSelectedIssueMember(result.member);
      setMemberEligibility(result);
      if (candidate.memberType === "student") {
        const classValue = result.member?.classValue || "";
        const section = result.member?.section || "";
        setIssueClassName(classValue);
        setIssueSection(section);
        if (classValue) {
          const [classOptions, sectionOptions] = await Promise.all([
            issueClasses.length ? Promise.resolve(issueClasses) : loadIssueClasses(),
            loadIssueSections(classValue),
          ]);
          if (requestId !== eligibilitySequence.current) return;
          if (!classOptions.includes(classValue)) setIssueClasses([...classOptions, classValue]);
          if (!sectionOptions.includes(section) && section) setIssueSections([...sectionOptions, section]);
        }
      }
    } catch (requestError) {
      if (requestId !== eligibilitySequence.current) return;
      const message = errorText(requestError, "Unable to check whether this member can borrow.");
      setMemberEligibility({ eligible: false, errors: [message], activeLoans: [], remainingBookLimit: 0 });
    } finally {
      if (requestId === eligibilitySequence.current) setEligibilityLoading(false);
    }
  };

  const searchIssueCopies = async (value) => {
    setBookSearch(value);
    const requestId = ++copyLookupSequence.current;
    if (value.trim().length < 2) {
      setIssueCopies([]);
      setCopyLookupLoading(false);
      return;
    }
    setCopyLookupLoading(true);
    try {
      const response = await API.get("/library/issue-copies", { params: { q: value.trim() } });
      if (requestId === copyLookupSequence.current) setIssueCopies(dataOf(response) || []);
    } catch (requestError) {
      if (requestId === copyLookupSequence.current) {
        notify.error(errorText(requestError, "Unable to search available copies."));
      }
    } finally {
      if (requestId === copyLookupSequence.current) setCopyLookupLoading(false);
    }
  };

  const searchBulkMembers = async (value) => {
    setBulkSearch(value);
    setBulkMember(null);
    if (value.trim().length < 2) {
      setBulkMembers([]);
      return;
    }
    try {
      const response = await API.get("/library/members", { params: { q: value.trim() } });
      setBulkMembers(dataOf(response) || []);
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to search members."));
    }
  };

  const returnAllForMember = async () => {
    if (!bulkMember) return false;
    setSaving(true);
    try {
      const response = await API.post("/library/loans/return-all", {
        memberType: bulkMember.memberType,
        memberId: bulkMember.id,
      });
      notify.success(`${dataOf(response)?.returned || 0} book(s) returned.`);
      setBulkDialog(false);
      setBulkSearch("");
      setBulkMembers([]);
      setBulkMember(null);
      await loadPage();
      return true;
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to return this member's books."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const issueBook = async () => {
    setSaving(true);
    try {
      await API.post("/library/loans/issue", issueForm);
      notify.success("Book issued.");
      closeIssueDialog();
      await loadPage();
      return true;
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to issue this copy."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const issueReservedBook = async (reservation) => {
    if (reservation.status !== "ready" || !reservation.heldCopyId?.accessionNumber) return;
    setIssueForm({
      accessionNumber: reservation.heldCopyId.accessionNumber,
      memberType: reservation.memberType,
      memberId: reservation.memberId,
      reservationId: reservation._id,
    });
    setIssueSearch(reservation.memberName);
    setBookSearch("");
    setIssueCopies([]);
    setSelectedIssueCopy(null);
    setIssueDialog(true);
    await selectIssueMember({
      id: String(reservation.memberId),
      memberType: reservation.memberType,
      name: reservation.memberName,
      memberNo: "",
    });
  };

  const submitReturn = async () => {
    if (!returnTarget) return false;
    if (returnForm.returnType === "damaged" && returnForm.reason.trim().length < 5) {
      notify.error("Enter a damage reason with at least five characters.");
      return false;
    }
    try {
      await API.post(`/library/loans/${returnTarget._id}/return`, returnForm);
      notify.success("Book returned.");
      setReturnTarget(null);
      setReturnForm({ returnType: "return", reason: "", collectCash: false, invoiceFine: false });
      await loadPage();
      return true;
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to return this copy."));
      return false;
    }
  };

  const printIssueSlip = async (loan) => {
    try {
      const response = await API.get(`/library/loans/${loan._id}/slip.pdf`, { responseType: "blob" });
      download(response.data, `library-issue-${loan.copyId?.accessionNumber || loan._id}.pdf`);
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to print the issue slip."));
    }
  };

  const collectFine = async (fine, mode) => {
    try {
      await API.post(`/library/fines/${fine._id}/collect`, { mode });
      notify.success(mode === "invoice" ? "Fine added to Fees." : "Fine collected.");
      await loadPage();
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to collect this fine."));
    }
  };

  const waiveFine = async () => {
    if (!waiveTarget) return false;
    setSaving(true);
    try {
      await API.post(`/library/fines/${waiveTarget._id}/waive`, { reason: waiveReason });
      notify.success("Fine waived.");
      setWaiveTarget(null);
      setWaiveReason("");
      await loadPage();
      return true;
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to waive this fine."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveSettings = async () => {
    setSaving(true);
    try {
      const response = await API.put("/library/settings", settingsForm);
      setSettings(dataOf(response));
      notify.success("Library rules saved.");
      setSettingsDialog(false);
      await loadPage();
      return true;
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to save Library rules."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const startStocktake = async () => {
    try {
      const response = await API.post("/library/stocktake", {});
      setActiveStocktake(dataOf(response));
      setStocktakeResult(null);
      setStocktakeScan("");
      notify.success("Stock verification started.");
      await loadPage();
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to start stock verification."));
    }
  };

  const scanStocktake = async (event) => {
    event.preventDefault();
    if (!activeStocktake || !stocktakeScan.trim()) return;
    try {
      const response = await API.post(`/library/stocktake/${activeStocktake._id}/scan`, { accessionNumber: stocktakeScan.trim() });
      setActiveStocktake((current) => ({ ...current, foundCount: response.data.data.foundCount }));
      setStocktakeScan("");
      notify.success(response.data.data.duplicate ? "This copy was already scanned." : "Copy marked as found.");
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to record this copy."));
    }
  };

  const closeStocktake = async () => {
    if (!activeStocktake) return;
    try {
      const response = await API.post(`/library/stocktake/${activeStocktake._id}/close`, {});
      setStocktakeResult(dataOf(response));
      setActiveStocktake(null);
      await loadPage();
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to close stock verification."));
    }
  };

  const importCsv = async (file) => {
    if (!file) return;
    try {
      const rows = csvRows(await file.text());
      const preview = dataOf(await API.post("/library/catalog/import/preview", { rows })) || [];
      setImportRows(rows);
      setImportPreview(preview.map((item) => ({ ...item, duplicateAction: item.duplicate ? "skip" : "" })));
      setImportDialog(true);
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to import this CSV."));
    }
  };

  const applyImport = async () => {
    const rows = importPreview
      .filter((item) => item.valid && (!item.duplicate || item.duplicateAction === "add_copies"))
      .map((item) => ({
        ...importRows[item.row - 1],
        ...(item.duplicate ? { duplicateAction: item.duplicateAction } : {}),
      }));
    if (!rows.length) {
      notify.error("Choose at least one valid row to import.");
      return false;
    }
    setSaving(true);
    try {
      const result = dataOf(await API.post("/library/catalog/import", { rows }));
      notify.success(`Imported ${result.copiesAdded} copies; created ${result.titlesCreated} titles.`);
      setImportDialog(false);
      await loadPage();
      return true;
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to import this CSV."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const exportReport = async () => {
    try {
      const response = await API.get("/library/reports/export.csv", {
        params: { report, ...(reportFrom ? { from: reportFrom } : {}), ...(reportTo ? { to: reportTo } : {}) },
        responseType: "blob",
      });
      download(response.data, `library-${report}.csv`);
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to export this report."));
    }
  };

  const bookColumns = useMemo(() => [
    { field: "title", header: "Book", body: (row) => <PersonCell name={row.title} subtext={row.author || row.isbn || "No author or ISBN"} /> },
    { field: "category", header: "Category" },
    { field: "language", header: "Language" },
    { field: "availability", header: "Available / total", body: (row) => `${row.available} / ${row.total}` },
    { field: "rack", header: "Shelf" },
  ], []);
  const loanColumns = useMemo(() => [
    { field: "memberName", header: "Member", body: (row) => <PersonCell name={row.memberName} subtext={row.memberType} /> },
    { field: "bookId.title", header: "Book", body: (row) => row.bookId?.title || "—" },
    { field: "copyId.accessionNumber", header: "Accession", body: (row) => row.copyId?.accessionNumber || "—" },
    { field: "issuedAt", header: "Issued", body: (row) => <DateCell value={row.issuedAt} /> },
    { field: "dueAt", header: "Due", body: (row) => <DateCell value={row.dueAt} /> },
    { field: "status", header: "Status", body: (row) => <StatusBadge>{row.status}</StatusBadge> },
  ], []);
  const fineColumns = useMemo(() => [
    { field: "memberName", header: "Member", body: (row) => <PersonCell name={row.memberName} subtext={row.memberType} /> },
    { field: "reason", header: "Reason" },
    { field: "amountPaise", header: "Amount", body: (row) => <CurrencyCell value={row.amountPaise / 100} /> },
    { field: "status", header: "Status", body: (row) => <StatusBadge>{row.status}</StatusBadge> },
    { field: "createdAt", header: "Added", body: (row) => <DateCell value={row.createdAt} /> },
  ], []);

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Library"
        description="Manage the branch catalog, borrowing, reservations, and fines."
        breadcrumbs={["People", "Library"]}
        actions={<SecondaryButton onClick={loadPage} icon={<FiRefreshCw aria-hidden="true" />}>Refresh</SecondaryButton>}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Issued today" value={summary.issuedToday || 0} icon={<FiBookOpen />} />
        <StatCard label="Due today" value={summary.dueToday || 0} icon={<FiTag />} />
        <StatCard label="Overdue" value={summary.overdue || 0} icon={<FiRefreshCw />} />
        <StatCard label="Fines collected this month" value={money(summary.finesCollectedThisMonthPaise)} />
      </div>
      <Tabs tabs={TABS} value={selectedTab} onChange={setTab} />

      {selectedTab === "catalog" && (
        <PremiumDataTable
          title="Catalog"
          subtitle="Search by title, author, ISBN, or accession number."
          columns={bookColumns}
          data={books}
          loading={loading}
          error={error}
          onRetry={loadPage}
          permissionModule="library"
          onSearchChange={setSearch}
          searchValue={search}
          searchPlaceholder="Search books"
          filters={(
            <>
              <Select aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)} className="w-full sm:w-44">
                <option value="">All categories</option>
                {categories.map((item) => <option key={item} value={item}>{item}</option>)}
              </Select>
              <Select aria-label="Filter by availability" value={availability} onChange={(event) => setAvailability(event.target.value)} className="w-full sm:w-44">
                <option value="">All availability</option>
                <option value="available">Available</option>
                <option value="unavailable">Unavailable</option>
              </Select>
            </>
          )}
          onAdd={startAddBook}
          addLabel="Add book"
          rowActions={{
            view: openBook,
            edit: startEditBook,
            getLabel: (row) => row.title,
            moreActions: (row) => [
              {
                label: "Add copies",
                disabled: Boolean(row.withdrawnAt),
                onSelect: addCopiesFromCatalog,
              },
              {
                label: "Print labels",
                disabled: !row.total,
                onSelect: printBookLabels,
              },
              {
                label: "Withdraw",
                disabled: Boolean(row.withdrawnAt),
                onSelect: setWithdrawTarget,
              },
            ],
          }}
          toolbarActions={(
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-[var(--color-border)] px-3 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-app-bg)]">
              <FiDownload aria-hidden="true" /> Import CSV
              <input className="sr-only" type="file" accept=".csv,text/csv" onChange={(event) => { importCsv(event.target.files?.[0]); event.target.value = ""; }} />
            </label>
          )}
          onRowClick={openBook}
          emptyTitle="No books in this catalog"
          emptyMessage="Add a title or import books to get started."
        />
      )}

      {selectedTab === "circulation" && (
        <PremiumDataTable
          title="Circulation"
          subtitle="Active loans and recent returns."
          columns={loanColumns}
          data={loans}
          loading={loading}
          error={error}
          onRetry={loadPage}
          permissionModule="library"
          searchPlaceholder="Search members or books"
          globalFilterFields={["memberName", "bookId.title", "copyId.accessionNumber", "status"]}
          onAdd={openIssueDialog}
          addLabel="Issue a book"
          toolbarActions={<SecondaryButton onClick={() => setBulkDialog(true)}>Quick return</SecondaryButton>}
          rowActions={{
            moreActions: (row) => row.status === "issued"
              ? [
                { label: "Return / record damage", onSelect: () => { setReturnTarget(row); setReturnForm({ returnType: "return", reason: "", collectCash: false, invoiceFine: false }); } },
                { label: "Renew loan", onSelect: async () => {
                  try {
                    await API.post(`/library/loans/${row._id}/renew`);
                    notify.success("Loan renewed.");
                    await loadPage();
                  } catch (requestError) {
                    notify.error(errorText(requestError, "Unable to renew this loan."));
                  }
                } },
                { label: "Print issue slip", onSelect: () => printIssueSlip(row) },
              ]
              : [],
          }}
          emptyTitle="No Library loans"
          emptyMessage="Issued books will appear here."
        />
      )}

      {selectedTab === "reservations" && (
        <PremiumDataTable
          title="Reservations"
          columns={[
            { field: "bookId.title", header: "Book", body: (row) => <PersonCell name={row.bookId?.title} subtext={row.bookId?.author} /> },
            { field: "memberName", header: "Member" },
            { field: "status", header: "Status", body: (row) => <StatusBadge>{row.status}</StatusBadge> },
            { field: "heldCopyId.accessionNumber", header: "Held copy", body: (row) => row.heldCopyId?.accessionNumber || "—" },
            { field: "heldUntil", header: "Hold expires", body: (row) => row.heldUntil ? <DateCell value={row.heldUntil} /> : "—" },
            { field: "createdAt", header: "Requested", body: (row) => <DateCell value={row.createdAt} /> },
          ]}
          data={reservations}
          loading={loading}
          error={error}
          onRetry={loadPage}
          permissionModule="library"
          rowActions={{
            moreActions: (row) => row.status === "ready"
              ? [{ label: "Issue reserved copy", onSelect: () => issueReservedBook(row) }]
              : [],
          }}
          emptyTitle="No active reservations"
          emptyMessage="New reservations will appear here."
        />
      )}

      {selectedTab === "fines" && (
        <PremiumDataTable
          title="Fines"
          columns={fineColumns}
          data={fines}
          loading={loading}
          error={error}
          onRetry={loadPage}
          permissionModule="library"
          searchPlaceholder="Search fines"
          globalFilterFields={["memberName", "reason", "status"]}
          rowActions={{
            moreActions: (row) => row.status === "unpaid"
              ? [
                { label: "Collect cash", onSelect: () => collectFine(row, "cash") },
                ...(row.memberType === "student" ? [{ label: "Add to Fees invoice", onSelect: () => collectFine(row, "invoice") }] : []),
                { label: "Waive with reason", onSelect: () => setWaiveTarget(row) },
              ]
              : [],
          }}
          emptyTitle="No fines recorded"
          emptyMessage="Fines are listed here when assessed."
        />
      )}

      {selectedTab === "stocktake" && (
        <section className="space-y-6 rounded-card border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-card sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[var(--color-text)]">Stock verification</h2>
              <p className="mt-1 text-sm text-muted">Scan accession numbers to mark copies found. Unscanned copies appear in the missing report.</p>
            </div>
            {!activeStocktake && <PrimaryButton onClick={startStocktake}>Start verification</PrimaryButton>}
          </div>
          {activeStocktake && (
            <div className="space-y-4 rounded-card border border-[var(--color-border)] p-4 sm:p-6">
              <p className="text-sm text-muted">Started {activeStocktake.createdAt ? new Date(activeStocktake.createdAt).toLocaleString() : "—"} · {activeStocktake.foundCount ?? activeStocktake.foundCopyIds?.length ?? 0} scanned</p>
              <form className="flex flex-wrap gap-4" onSubmit={scanStocktake}>
                <Input aria-label="Accession number" placeholder="Scan or enter accession number" value={stocktakeScan} onChange={(event) => setStocktakeScan(event.target.value)} />
                <PrimaryButton type="submit">Mark found</PrimaryButton>
                <SecondaryButton type="button" onClick={closeStocktake}>Finish and show missing</SecondaryButton>
              </form>
            </div>
          )}
          {stocktakeResult && (
            <PremiumDataTable
              title={`Missing copies (${stocktakeResult.missing?.length || 0})`}
              columns={[
                { field: "bookId.title", header: "Book", body: (copy) => copy.bookId?.title || "—" },
                { field: "accessionNumber", header: "Accession" },
                { field: "status", header: "Last known status", body: (copy) => <StatusBadge>{copy.status}</StatusBadge> },
              ]}
              data={stocktakeResult.missing || []}
              hideExport
              emptyTitle="All copies found"
              emptyMessage="No copies were missing in this stock verification."
            />
          )}
          <PremiumDataTable
            title="Recent verifications"
            columns={[
              { field: "title", header: "Verification" },
              { field: "status", header: "Status", body: (row) => <StatusBadge>{row.status}</StatusBadge> },
              { field: "createdAt", header: "Started", body: (row) => <DateCell value={row.createdAt} /> },
            ]}
            data={stocktakes}
            loading={loading}
            hideExport
            emptyTitle="No stock verification history"
            emptyMessage="Start a verification when you are ready to scan copies."
          />
        </section>
      )}

      {selectedTab === "reports" && (
        <PremiumDataTable
          title={REPORTS.find(([value]) => value === report)?.[1]}
          columns={reportRows.length
            ? Object.keys(reportRows[0]).map((field) => ({
              field,
              header: field.replace(/([A-Z])/g, " $1").replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase()),
              body: (row) => {
                const value = field.split(".").reduce((current, key) => current?.[key], row);
                if (field.toLowerCase().includes("date") || field.endsWith("At")) return <DateCell value={value} />;
                if (field === "amountPaise") return <CurrencyCell value={Number(value) / 100} />;
                if (value && typeof value === "object") return value.title || value.accessionNumber || JSON.stringify(value);
                return value ?? "—";
              },
            }))
            : [{ field: "message", header: "Report" }]}
          data={reportRows}
          loading={loading}
          error={error}
          onRetry={loadPage}
          permissionModule="library"
          hideExport
          filters={(
            <div className="flex flex-wrap gap-2">
              <Select aria-label="Choose report" value={report} onChange={(event) => setReport(event.target.value)} className="w-full sm:w-60">
                {REPORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
              <Input aria-label="Report from date" type="date" value={reportFrom} onChange={(event) => setReportFrom(event.target.value)} />
              <Input aria-label="Report to date" type="date" value={reportTo} onChange={(event) => setReportTo(event.target.value)} />
            </div>
          )}
          toolbarActions={<SecondaryButton onClick={exportReport} icon={<FiDownload aria-hidden="true" />}>Export CSV</SecondaryButton>}
          emptyTitle="No report data"
          emptyMessage="There are no rows for this report yet."
        />
      )}

      {selectedTab === "settings" && (
        <section className="rounded-card border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-card sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[var(--color-text)]">Library rules</h2>
              <p className="mt-1 text-sm text-muted">Configure member loan limits, renewals, reservations, and fines.</p>
            </div>
            <PrimaryButton onClick={() => setSettingsDialog(true)}>Edit rules</PrimaryButton>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {["student", "teacher", "staff"].map((type) => (
              <div key={type} className="rounded-card border border-[var(--color-border)] p-4">
                <h3 className="font-semibold capitalize text-[var(--color-text)]">{type}</h3>
                <p className="mt-2 text-sm text-muted">{settings.memberRules?.[type]?.maxBooks ?? 0} books · {settings.memberRules?.[type]?.loanDays ?? 0} loan days</p>
                <p className="text-sm text-muted">{settings.memberRules?.[type]?.renewalCount ?? 0} renewals of {settings.memberRules?.[type]?.renewalDays ?? 0} days</p>
              </div>
            ))}
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <p className="text-sm text-muted">Fine per day: {money(settings.finePerDayPaise)}</p>
            <p className="text-sm text-muted">Grace days: {settings.graceDays || 0}</p>
            <p className="text-sm text-muted">Maximum fine: {money(settings.maxFinePerBookPaise)}</p>
            <p className="text-sm text-muted">Accession prefix: {settings.accessionPrefix || "LIB"}</p>
            <p className="text-sm text-muted">Reservation hold: {settings.reservationHoldDays || 0} days</p>
            <p className="text-sm text-muted">Multiple copies of one title per member: {settings.allowMultipleCopiesSameTitle ? "Allowed" : "Not allowed"}</p>
            <p className="text-sm text-muted">Skip holidays and weekly offs: {settings.skipHolidays ? "Yes" : "No"}</p>
          </div>
        </section>
      )}

      <DetailDrawer
        visible={Boolean(detail)}
        onHide={closeDetail}
        title={detail?.book?.title || "Book details"}
        status={detail?.book?.withdrawnAt ? "Withdrawn" : detail?.book?.referenceOnly ? "Reference only" : undefined}
        ariaLabel="book details"
        actions={(
          <div className="flex flex-wrap justify-end gap-3">
            <SecondaryButton onClick={() => setCopyDialog(true)} disabled={Boolean(detail?.book?.withdrawnAt)}>Add copies</SecondaryButton>
            <PrimaryButton
              onClick={openIssueDialog}
              disabled={Boolean(detail?.book?.withdrawnAt || detail?.book?.referenceOnly || detail?.book?.notForIssue)}
            >
              Issue copy
            </PrimaryButton>
          </div>
        )}
      >
        {detail?.book && (
          <div className="space-y-4">
            <section className="grid gap-4 sm:grid-cols-2">
              <p><span className="text-muted">Author</span><br />{detail.book.author || "—"}</p>
              <p><span className="text-muted">ISBN</span><br />{detail.book.isbn || "—"}</p>
              <p><span className="text-muted">Category</span><br />{detail.book.category || "—"}</p>
              <p><span className="text-muted">Shelf</span><br />{detail.book.rack || "—"}</p>
              <p><span className="text-muted">Price</span><br />{money(detail.book.pricePaise)}</p>
              <p><span className="text-muted">Publisher</span><br />{detail.book.publisher || "—"}</p>
              <p><span className="text-muted">Edition</span><br />{detail.book.edition || "—"}</p>
              <p><span className="text-muted">Language</span><br />{detail.book.language || "—"}</p>
              <p><span className="text-muted">Cover image</span><br />{detail.book.coverUrl || "—"}</p>
              {detail.book.withdrawnAt && <p><StatusBadge>Withdrawn</StatusBadge></p>}
              <p><span className="text-muted">Description</span><br />{detail.book.description || "—"}</p>
            </section>
            <section>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-semibold text-[var(--color-text)]">Copies ({detail.copies?.length || 0})</h3>
                <SecondaryButton onClick={printLabels} disabled={!selectedCopies.length} icon={<FiTag aria-hidden="true" />}>Print labels</SecondaryButton>
              </div>
              <PremiumDataTable
                columns={[
                  { field: "accessionNumber", header: "Accession" },
                  { field: "condition", header: "Condition" },
                  { field: "rack", header: "Rack", body: (copy) => copy.rack || detail.book.rack || "—" },
                  { field: "status", header: "Status", body: (copy) => <StatusBadge>{copy.status}</StatusBadge> },
                ]}
                data={detail.copies || []}
                rowActions={{
                  edit: editCopy,
                  getLabel: (copy) => copy.accessionNumber,
                }}
                selectableRows
                selection={selectedCopies}
                onSelectionChange={(event) => setSelectedCopies(event.value)}
                hideExport
                emptyTitle="No copies"
                emptyMessage="Add a physical copy to this title."
              />
            </section>
            <section>
              <h3 className="mb-2 font-semibold text-[var(--color-text)]">Issue history</h3>
              <ul className="max-h-72 space-y-3 overflow-y-auto rounded-card border border-[var(--color-border)] p-4">
                {(detail.history || []).length === 0 && <li className="text-sm text-muted">No issue history yet.</li>}
                {(detail.history || []).map((item) => (
                  <li key={item._id} className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] pb-2 last:border-0">
                    <span><StatusBadge>{item.kind}</StatusBadge><span className="ml-2 text-sm">{item.memberName || "—"}</span></span>
                    <DateCell value={item.createdAt} />
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </DetailDrawer>

      <FormDialog
        visible={bookDialog}
        onHide={() => { setBookDialog(false); setDuplicateTitle(null); }}
        title={editingBookId ? "Edit book" : "Add book"}
        subtitle={editingBookId ? "Update the catalog title details." : "Add the title and initial physical copies to this branch catalog."}
        onSubmit={saveBook}
        saving={saving}
        submitLabel={editingBookId ? "Save changes" : "Add book"}
        size="lg"
        formClassName="library-dialog-form"
      >
        {duplicateTitle && (
          <div className="md:col-span-2 rounded-card border border-[var(--color-warning)] bg-[rgb(var(--color-warning-soft-rgb))] p-4 text-sm text-[rgb(var(--color-warning-text-rgb))]">
            <p>
              A title with this ISBN already exists: <strong>{duplicateTitle.title}</strong>.
              Add copies to that title instead?
            </p>
            <SecondaryButton className="mt-3" onClick={addDuplicateCopies}>
              Add copies to existing title
            </SecondaryButton>
          </div>
        )}
        <Input label="Title*" value={bookForm.title} onChange={(event) => setBookForm({ ...bookForm, title: event.target.value })} required className="md:col-span-2" />
        <Input label="Author" value={bookForm.author} onChange={(event) => setBookForm({ ...bookForm, author: event.target.value })} />
        <Input label="ISBN" value={bookForm.isbn} onChange={(event) => setBookForm({ ...bookForm, isbn: event.target.value })} />
        <Input label="Publisher" value={bookForm.publisher} onChange={(event) => setBookForm({ ...bookForm, publisher: event.target.value })} />
        <Input label="Edition" value={bookForm.edition} onChange={(event) => setBookForm({ ...bookForm, edition: event.target.value })} />
        <Input label="Language" value={bookForm.language} onChange={(event) => setBookForm({ ...bookForm, language: event.target.value })} />
        <Input label="Category" value={bookForm.category} onChange={(event) => setBookForm({ ...bookForm, category: event.target.value })} />
        <Input label="Subject" value={bookForm.subject} onChange={(event) => setBookForm({ ...bookForm, subject: event.target.value })} />
        <Input label="Price (₹)" type="number" min="0" step="0.01" value={bookForm.price} onChange={(event) => setBookForm({ ...bookForm, price: event.target.value })} />
        <Input label="Rack / shelf" value={bookForm.rack} onChange={(event) => setBookForm({ ...bookForm, rack: event.target.value })} />
        {!editingBookId && (
          <>
            <Input label="Initial copies" type="number" min="1" max="500" value={bookForm.copyCount} onChange={(event) => setBookForm({ ...bookForm, copyCount: event.target.value })} />
            <Select label="Condition" value={bookForm.condition} onChange={(event) => setBookForm({ ...bookForm, condition: event.target.value })}>
              {["new", "good", "fair", "poor"].map((value) => <option key={value} value={value}>{value}</option>)}
            </Select>
          </>
        )}
        <Input label="Cover image URL (optional)" value={bookForm.coverUrl} onChange={(event) => setBookForm({ ...bookForm, coverUrl: event.target.value })} className="md:col-span-2" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bookForm.referenceOnly} onChange={(event) => setBookForm({ ...bookForm, referenceOnly: event.target.checked })} /> Reference only</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={bookForm.notForIssue} onChange={(event) => setBookForm({ ...bookForm, notForIssue: event.target.checked })} /> Not for issue</label>
      </FormDialog>

      <FormDialog
        visible={Boolean(copyEditTarget)}
        onHide={() => setCopyEditTarget(null)}
        title="Edit copy"
        subtitle={copyEditTarget?.accessionNumber}
        onSubmit={saveCopy}
        saving={saving}
        submitLabel="Save changes"
        formClassName="library-dialog-form"
      >
        <Select label="Condition" value={copyForm.condition} onChange={(event) => setCopyForm({ ...copyForm, condition: event.target.value })}>
          {["new", "good", "fair", "poor"].map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>
        <Input label="Rack / shelf" value={copyForm.rack} onChange={(event) => setCopyForm({ ...copyForm, rack: event.target.value })} />
        {["issued", "reserved"].includes(copyEditTarget?.status) ? (
          <p className="text-sm text-muted">
            Status: <StatusBadge>{copyEditTarget.status}</StatusBadge>. Issued or reserved status cannot be changed here.
          </p>
        ) : (
          <Select label="Status" value={copyForm.status} onChange={(event) => setCopyForm({ ...copyForm, status: event.target.value })}>
            {["available", "damaged", "withdrawn", "lost"].map((value) => <option key={value} value={value}>{value}</option>)}
          </Select>
        )}
        <p className="text-sm text-muted">Accession number: {copyEditTarget?.accessionNumber} (cannot be changed)</p>
      </FormDialog>

      <FormDialog visible={copyDialog} onHide={() => setCopyDialog(false)} title="Add copies" subtitle={detail?.book?.title} onSubmit={addCopies} saving={saving} submitLabel="Add copies" formClassName="library-dialog-form">
        <Input label="Number of copies*" type="number" min="1" max="500" value={copyCount} onChange={(event) => setCopyCount(event.target.value)} required />
      </FormDialog>

      <FormDialog
        visible={issueDialog}
        onHide={closeIssueDialog}
        title="Issue a book"
        subtitle="Select an active member, confirm eligibility, then choose an available copy."
        onSubmit={issueBook}
        saving={saving}
        submitDisabled={!issueForm.memberId || !memberEligibility?.eligible || !issueForm.accessionNumber}
        submitLabel="Issue book"
        size="lg"
        formClassName="library-dialog-form"
      >
        <Select
          label="Member type*"
          value={issueForm.memberType}
          onChange={(event) => changeIssueMemberType(event.target.value)}
          required
        >
          <option value="">Choose member type</option>
          <option value="student">Student</option>
          <option value="teacher">Teacher</option>
          <option value="staff">Staff</option>
        </Select>

        {issueForm.memberType === "student" && (
          <>
            <Select
              label="Class*"
              value={issueClassName}
              disabled={!issueForm.memberType || !issueClasses.length}
              onChange={(event) => changeIssueClass(event.target.value)}
              required
            >
              <option value="">Choose class</option>
              {issueClasses.map((className) => <option key={className} value={className}>{className}</option>)}
            </Select>
            <Select
              label="Section*"
              value={issueSection}
              disabled={!issueClassName || !issueSections.length}
              onChange={(event) => changeIssueSection(event.target.value)}
              required
            >
              <option value="">Choose section</option>
              {issueSections.map((section) => <option key={section} value={section}>{section}</option>)}
            </Select>
          </>
        )}

        {issueForm.memberType && (issueForm.memberType !== "student" || (issueClassName && issueSection)) && (
          <>
            <Input
              label={issueForm.memberType === "student" ? "Find student*" : issueForm.memberType === "teacher" ? "Find teacher*" : "Find staff*"}
              value={issueSearch}
              disabled={issueForm.memberType === "student" && (!issueClassName || !issueSection)}
              onChange={(event) => {
                setIssueForm((current) => ({ ...current, reservationId: "" }));
                searchMembers(event.target.value);
              }}
              hint={issueForm.memberType === "student" ? "Search by student name or admission number." : "Search by name or employee ID."}
              className="md:col-span-2"
            />
            {(memberLookupLoading || members.length > 0 || issueSearch.length >= 2) && (
              <div className="md:col-span-2">
                <ul className="max-h-48 divide-y divide-[var(--color-border)] overflow-y-auto rounded-card border border-[var(--color-border)]">
                  {memberLookupLoading && <li className="p-3 text-sm text-muted">Searching active {issueForm.memberType}s...</li>}
                  {!memberLookupLoading && members.map((member) => (
                    <li key={`${member.memberType}-${member.id}`}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-[var(--color-app-bg)]"
                        onClick={() => selectIssueMember(member)}
                      >
                        <span>
                          <span className="block font-medium text-[var(--color-text)]">{member.name}</span>
                          <span className="block text-muted">
                            {[member.memberNo, member.className, member.section].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <StatusBadge>{issueForm.memberType}</StatusBadge>
                      </button>
                    </li>
                  ))}
                  {!memberLookupLoading && issueSearch.length >= 2 && !members.length && (
                    <li className="p-3 text-sm text-muted">No active {issueForm.memberType}s found for this search.</li>
                  )}
                </ul>
              </div>
            )}
          </>
        )}

        {selectedIssueMember && (
          <section className="space-y-3 rounded-card border border-[var(--color-border)] bg-[var(--color-surface)] p-4 md:col-span-2" aria-label="Selected member details">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-sm font-semibold text-[var(--color-accent)]" aria-hidden="true">
                {selectedMemberPhotoUrl
                  ? <img src={selectedMemberPhotoUrl} alt="" className="h-full w-full object-cover" />
                  : selectedIssueMember.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-[var(--color-text)]">{selectedIssueMember.name}</p>
                <p className="text-sm text-muted">
                  {[selectedIssueMember.memberNo, selectedIssueMember.className, selectedIssueMember.section].filter(Boolean).join(" · ")}
                </p>
              </div>
              <StatusBadge>{selectedIssueMember.memberType}</StatusBadge>
            </div>
            {eligibilityLoading ? (
              <p className="text-sm text-muted">Checking borrowing eligibility...</p>
            ) : memberEligibility && (
              <>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
                  <span>Books currently issued: {memberEligibility.issuedCount || 0}</span>
                  <span>Limit left: {memberEligibility.remainingBookLimit || 0}</span>
                  <span>Outstanding fines: {money(memberEligibility.outstandingFinePaise || 0)}</span>
                </div>
                {memberEligibility.activeLoans?.length > 0 && (
                  <ul className="space-y-1 text-sm text-muted">
                    {memberEligibility.activeLoans.map((loan) => (
                      <li key={loan._id || `${loan.copyId?.accessionNumber}-${loan.dueAt}`}>
                        {loan.bookId?.title || "Book"} · {loan.copyId?.accessionNumber || "—"} · Due <DateCell value={loan.dueAt} />
                      </li>
                    ))}
                  </ul>
                )}
                {memberEligibility.errors?.length > 0 ? (
                  <ul className="space-y-1 text-sm text-[var(--color-danger)]" role="alert">
                    {memberEligibility.errors.map((message) => <li key={message}>{message}</li>)}
                  </ul>
                ) : (
                  <p className="text-sm text-[var(--color-success)]">Eligible to borrow.</p>
                )}
              </>
            )}
          </section>
        )}

        <Input
          label="Scan or enter accession number*"
          value={issueForm.accessionNumber}
          disabled={!selectedIssueMember || eligibilityLoading || !memberEligibility?.eligible}
          onChange={(event) => {
            setSelectedIssueCopy(null);
            setIssueForm((current) => ({
              ...current,
              accessionNumber: event.target.value.toUpperCase(),
              reservationId: "",
            }));
          }}
          required
          className="md:col-span-2"
        />
        <Input
          label="Search available copies by title"
          value={bookSearch}
          disabled={!selectedIssueMember || eligibilityLoading || !memberEligibility?.eligible}
          onChange={(event) => searchIssueCopies(event.target.value)}
          hint="Search a title, author, ISBN, or accession number."
          className="md:col-span-2"
        />
        {(copyLookupLoading || issueCopies.length > 0 || bookSearch.length >= 2) && (
          <div className="md:col-span-2">
            <ul className="max-h-48 divide-y divide-[var(--color-border)] overflow-y-auto rounded-card border border-[var(--color-border)]">
              {copyLookupLoading && <li className="p-3 text-sm text-muted">Searching available copies...</li>}
              {!copyLookupLoading && issueCopies.map((copy) => (
                <li key={copy._id}>
                  <button
                    type="button"
                    aria-label={`Select copy ${copy.accessionNumber}`}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-[var(--color-app-bg)] ${selectedIssueCopy?._id === copy._id ? "bg-[var(--color-accent-soft)]" : ""}`}
                    onClick={() => {
                      setSelectedIssueCopy(copy);
                      setIssueForm((current) => ({
                        ...current,
                        accessionNumber: copy.accessionNumber,
                        reservationId: "",
                      }));
                      setIssueCopies([]);
                      setBookSearch("");
                    }}
                  >
                    <span>
                      <span className="block font-medium text-[var(--color-text)]">{copy.bookId?.title}</span>
                      <span className="block text-muted">{copy.bookId?.author || "—"} · {copy.accessionNumber}</span>
                    </span>
                    <StatusBadge>Available</StatusBadge>
                  </button>
                </li>
              ))}
              {!copyLookupLoading && bookSearch.length >= 2 && !issueCopies.length && (
                <li className="p-3 text-sm text-muted">No available copies found.</li>
              )}
            </ul>
          </div>
        )}
      </FormDialog>

      <FormDialog visible={bulkDialog} onHide={() => setBulkDialog(false)} title="Quick return by member" subtitle="Return every currently issued book for a member." onSubmit={returnAllForMember} saving={saving} submitLabel="Return all books" formClassName="library-dialog-form">
        <Input label="Search member*" value={bulkSearch} onChange={(event) => searchBulkMembers(event.target.value)} hint="Search by name, admission number, or employee ID." className="md:col-span-2" />
        <div className="md:col-span-2">
          <ul className="max-h-48 divide-y divide-[var(--color-border)] overflow-y-auto rounded-card border border-[var(--color-border)]">
            {bulkMembers.map((member) => (
              <li key={`${member.memberType}-${member.id}`}>
                <button type="button" className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-[var(--color-app-bg)] ${bulkMember?.id === member.id ? "bg-[var(--color-accent-soft)]" : ""}`} onClick={() => setBulkMember(member)}>
                  <span>{member.name}<span className="ml-2 text-muted">{member.className || member.memberNo}</span></span>
                  <StatusBadge>{member.memberType}</StatusBadge>
                </button>
              </li>
            ))}
            {bulkSearch.length >= 2 && !bulkMembers.length && <li className="p-3 text-sm text-muted">No eligible members found.</li>}
          </ul>
        </div>
      </FormDialog>

      <FormDialog visible={importDialog} onHide={() => setImportDialog(false)} title="Preview catalog import" subtitle={`${importPreview.filter((item) => item.valid).length} valid row(s) · review duplicate ISBNs before importing.`} onSubmit={applyImport} saving={saving} submitLabel="Import selected rows" size="lg" formClassName="library-dialog-form">
        <div className="max-h-[55vh] space-y-3 overflow-y-auto md:col-span-2">
          {importPreview.map((item) => (
            <div key={item.row} className="grid gap-2 rounded-card border border-[var(--color-border)] p-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <p className="font-medium text-[var(--color-text)]">{item.row}. {item.title || "Untitled"}{item.isbn ? ` · ${item.isbn}` : ""}</p>
                {item.warning && <p className="mt-1 text-sm text-warning">{item.warning}</p>}
                {!item.valid && <p className="mt-1 text-sm text-danger">This row will not be imported.</p>}
              </div>
              {item.duplicate && item.valid && (
                <Select aria-label={`Duplicate ISBN action for row ${item.row}`} value={item.duplicateAction} onChange={(event) => setImportPreview((current) => current.map((row) => row.row === item.row ? { ...row, duplicateAction: event.target.value } : row))}>
                  <option value="skip">Skip this row</option>
                  <option value="add_copies">Add copies to existing title</option>
                </Select>
              )}
            </div>
          ))}
        </div>
      </FormDialog>

      <FormDialog visible={Boolean(returnTarget)} onHide={() => setReturnTarget(null)} title="Return a book" subtitle={`${returnTarget?.memberName || ""} · ${returnTarget?.bookId?.title || ""}`} onSubmit={submitReturn} saving={saving} submitLabel="Complete return" formClassName="library-dialog-form">
        <Select label="Return condition" value={returnForm.returnType} onChange={(event) => setReturnForm({ ...returnForm, returnType: event.target.value })}>
          <option value="return">Returned in good condition</option>
          <option value="damaged">Return with damage</option>
          <option value="lost">Mark as lost</option>
        </Select>
        {returnForm.returnType === "damaged" && (
          <Input label="Damage reason*" value={returnForm.reason} onChange={(event) => setReturnForm({ ...returnForm, reason: event.target.value })} minLength={5} required />
        )}
        {returnTarget?.memberType === "student" && (
          <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={returnForm.collectCash} onChange={(event) => setReturnForm({ ...returnForm, collectCash: event.target.checked, invoiceFine: false })} /> Collect any fine in cash now</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={returnForm.invoiceFine} onChange={(event) => setReturnForm({ ...returnForm, invoiceFine: event.target.checked, collectCash: false })} /> Add any fine to Fees invoice</label>
          </>
        )}
      </FormDialog>

      <FormDialog visible={settingsDialog} onHide={() => setSettingsDialog(false)} title="Library rules" subtitle="Loan limits and fine settings apply per branch." onSubmit={saveSettings} saving={saving} submitLabel="Save rules" size="lg" formClassName="library-dialog-form">
        {["student", "teacher", "staff"].map((type) => (
          <fieldset key={type} className="grid grid-cols-2 gap-4 rounded-card border border-[var(--color-border)] p-4 sm:p-6 md:col-span-2 md:grid-cols-4">
            <legend className="px-1 text-sm font-semibold capitalize">{type}</legend>
            {[
              ["maxBooks", "Max books"],
              ["loanDays", "Loan days"],
              ["renewalCount", "Renewals"],
              ["renewalDays", "Renewal days"],
            ].map(([field, label]) => (
              <Input key={field} label={label} type="number" min="0" value={settingsForm.memberRules?.[type]?.[field] ?? ""} onChange={(event) => setSettingsForm({
                ...settingsForm,
                memberRules: {
                  ...settingsForm.memberRules,
                  [type]: { ...settingsForm.memberRules[type], [field]: Number(event.target.value) },
                },
              })} />
            ))}
          </fieldset>
        ))}
        <Input label="Accession prefix" value={settingsForm.accessionPrefix || ""} onChange={(event) => setSettingsForm({ ...settingsForm, accessionPrefix: event.target.value })} />
        <Input label="Reservation hold (days)" type="number" min="1" value={settingsForm.reservationHoldDays ?? 3} onChange={(event) => setSettingsForm({ ...settingsForm, reservationHoldDays: Number(event.target.value) })} />
        <Input label="Fine per day (₹)" type="number" min="0" step="0.01" value={(settingsForm.finePerDayPaise || 0) / 100} onChange={(event) => setSettingsForm({ ...settingsForm, finePerDayPaise: Math.round(Number(event.target.value || 0) * 100) })} />
        <Input label="Grace days" type="number" min="0" value={settingsForm.graceDays ?? 0} onChange={(event) => setSettingsForm({ ...settingsForm, graceDays: Number(event.target.value) })} />
        <Input label="Maximum fine per book (₹)" type="number" min="0" step="0.01" value={(settingsForm.maxFinePerBookPaise || 0) / 100} onChange={(event) => setSettingsForm({ ...settingsForm, maxFinePerBookPaise: Math.round(Number(event.target.value || 0) * 100) })} />
        <Input label="Lost book processing fee (₹)" type="number" min="0" step="0.01" value={(settingsForm.lostBookProcessingFeePaise || 0) / 100} onChange={(event) => setSettingsForm({ ...settingsForm, lostBookProcessingFeePaise: Math.round(Number(event.target.value || 0) * 100) })} />
        <Input label="Damaged book fine (₹)" type="number" min="0" step="0.01" value={(settingsForm.damagedBookFinePaise || 0) / 100} onChange={(event) => setSettingsForm({ ...settingsForm, damagedBookFinePaise: Math.round(Number(event.target.value || 0) * 100) })} />
        <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={Boolean(settingsForm.skipHolidays)} onChange={(event) => setSettingsForm({ ...settingsForm, skipHolidays: event.target.checked })} /> Do not count holidays and weekly offs when calculating fines</label>
        <label className="flex items-center gap-2 text-sm md:col-span-2">
          <input
            type="checkbox"
            checked={Boolean(settingsForm.allowMultipleCopiesSameTitle)}
            onChange={(event) => setSettingsForm({
              ...settingsForm,
              allowMultipleCopiesSameTitle: event.target.checked,
            })}
          />
          Allow more than one copy of the same title to one member
        </label>
      </FormDialog>

      <FormDialog visible={Boolean(waiveTarget)} onHide={() => setWaiveTarget(null)} title="Waive Library fine" subtitle="A waiver is audited and requires a reason." onSubmit={waiveFine} saving={saving} submitLabel="Waive fine" formClassName="library-dialog-form">
        <p className="text-sm text-muted">{waiveTarget?.memberName} · {money(waiveTarget?.amountPaise)}</p>
        <Input label="Reason*" value={waiveReason} onChange={(event) => setWaiveReason(event.target.value)} minLength={5} required className="md:col-span-2" />
      </FormDialog>

      <ConfirmPopup
        visible={Boolean(withdrawTarget)}
        onHide={() => setWithdrawTarget(null)}
        header="Withdraw Library title?"
        message="This withdraws all available, damaged, and lost copies. A title with issued, reserved, or queued copies cannot be withdrawn. Catalog and transaction history are retained."
        acceptLabel={saving ? "Withdrawing..." : "Withdraw"}
        acceptLoading={saving}
        accept={withdrawBook}
        reject={() => setWithdrawTarget(null)}
      />
    </section>
  );
}
