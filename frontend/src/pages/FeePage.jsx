import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { FaBell, FaEdit, FaFileImport, FaMoneyBillWave, FaPlus, FaReceipt, FaTrash } from "react-icons/fa";
import API from "../services/api";
import FeeImportModal from "../components/FeeImportModal";
import Card from "../components/UI/Card";
import Button from "../components/UI/Button";
import Input from "../components/UI/Input";
import Select from "../components/UI/Select";
import Badge from "../components/UI/Badge";
import EmptyState from "../components/UI/EmptyState";
import PageHeader from "../components/UI/PageHeader";
import FormDialog from "../components/UI/FormDialog";
import ViewDialog from "../components/UI/ViewDialog";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import { notify } from "../utils/toast.jsx";
import { Table, TableHead, TableBody, TableRow, TableCell, TableSkeleton } from "../components/UI";
import { usePermission } from "../features/auth/permissions";
import CalendarDateWarning from "../components/CalendarDateWarning";
import Tabs from "../components/UI/Tabs";
import RecordAuditHistory from "../components/RecordAuditHistory";

const methods = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "card", label: "Card" },
  { value: "online", label: "Online" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];
const money = (amount, currency = "INR") =>
  new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(amount || 0);
const initialFeeForm = () => ({ studentId: "", title: "", amount: "", dueDate: "", description: "" });

export default function FeePage() {
  const user = useSelector((state) => state.auth.user);
  const selectedYearId = useSelector((state) => state.academicYear.selectedYearId);
  const selectedYear = useSelector((state) => state.academicYear.years.find((year) => year._id === selectedYearId));
  const canCreateFees = usePermission("fees", "create");
  const canEditFees = usePermission("fees", "edit");
  const canViewAudit = usePermission("audit_log", "view");
  const canViewClasses = usePermission("classes", "view");
  const isAdmin = user?.role === "admin";
  const yearReadOnly = selectedYear?.status === "closed";
  const canCreateFeeRecord = isAdmin && canCreateFees;
  const canImportFees = canCreateFeeRecord && canEditFees && !yearReadOnly;
  const canRecordPayments = isAdmin && canEditFees && !yearReadOnly;
  const canSendFeeReminders = isAdmin && canEditFees;
  const canManageConcessions = isAdmin && canEditFees;
  const canAddFeeRecord = canCreateFeeRecord && Boolean(selectedYear) && !yearReadOnly;
  const canSubmitPayments =
    ["student", "parent"].includes(user?.role) && canCreateFees && !yearReadOnly;
  const [fees, setFees] = useState([]);
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [feeModalOpen, setFeeModalOpen] = useState(false);
  const [paymentFee, setPaymentFee] = useState(null);
  const [reviewSubmission, setReviewSubmission] = useState(null);
  const [reviewNote, setReviewNote] = useState("");
  const [expandedFeeId, setExpandedFeeId] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [reviewStatusFilter, setReviewStatusFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [feeForm, setFeeForm] = useState(initialFeeForm);
  const [feeClassName, setFeeClassName] = useState("");
  const [feeSectionId, setFeeSectionId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [paymentForm, setPaymentForm] = useState({ amount: "", method: "cash", reference: "" });
  const [savingFee, setSavingFee] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const [savingReview, setSavingReview] = useState(false);
  const [reminderFeeId, setReminderFeeId] = useState("");
  const [sendingBulkReminders, setSendingBulkReminders] = useState(false);
  const [activeTab, setActiveTab] = useState("invoices");
  const [detailFee, setDetailFee] = useState(null);
  const [feeDetailTab, setFeeDetailTab] = useState("invoice");
  const [concessions, setConcessions] = useState([]);
  const [concessionsLoading, setConcessionsLoading] = useState(false);
  const [concessionDialogOpen, setConcessionDialogOpen] = useState(false);
  const [editingConcession, setEditingConcession] = useState(null);
  const [concessionClassName, setConcessionClassName] = useState("");
  const [concessionSectionId, setConcessionSectionId] = useState("");
  const [concessionStudentSearch, setConcessionStudentSearch] = useState("");
  const [concessionStudents, setConcessionStudents] = useState([]);
  const [concessionStudentsLoading, setConcessionStudentsLoading] = useState(false);
  const [concessionForm, setConcessionForm] = useState({
    studentId: "",
    feeHead: "",
    discountType: "percent",
    value: "",
    reason: "",
    isActive: true,
  });
  const [deleteConcession, setDeleteConcession] = useState(null);
  const [savingConcession, setSavingConcession] = useState(false);
  const [deletingConcession, setDeletingConcession] = useState(false);

  const fetchFees = useCallback(async () => {
    try {
      const response = await API.get("/fees", {
        params: {
          page,
          limit: 10,
          ...(statusFilter !== "all" && { status: statusFilter }),
          ...(reviewStatusFilter !== "all" && { reviewStatus: reviewStatusFilter }),
          ...(classFilter && { classId: classFilter }),
        },
      });
      setFees(response.data.data || []);
      setTotalPages(Math.max(1, response.data.totalPages || 1));
    } catch (error) {
      notify.error(error.response?.data?.message || "Failed to load fees");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, reviewStatusFilter, classFilter]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const response = await API.get("/fees", {
          params: {
            page,
            limit: 10,
            ...(statusFilter !== "all" && { status: statusFilter }),
            ...(reviewStatusFilter !== "all" && { reviewStatus: reviewStatusFilter }),
            ...(classFilter && { classId: classFilter }),
          },
        });
        if (!active) return;
        setFees(response.data.data || []);
        setTotalPages(Math.max(1, response.data.totalPages || 1));
      } catch (error) {
        if (active) notify.error(error.response?.data?.message || "Failed to load fees");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [page, statusFilter, reviewStatusFilter, classFilter]);

  useEffect(() => {
    if (!isAdmin || !canViewClasses) return;
    API.get("/classes", { params: { page: 1, limit: 100 } })
      .then((response) => setClasses(response.data.data || []))
      .catch((error) => notify.error(error.response?.data?.message || "Failed to load classes"));
  }, [isAdmin, canViewClasses]);

  const feeClassNames = [...new Set(classes.map((schoolClass) => schoolClass.className))].sort();
  const feeSections = classes.filter((schoolClass) => schoolClass.className === feeClassName);
  const concessionSections = classes.filter((schoolClass) => schoolClass.className === concessionClassName);

  const fetchConcessions = useCallback(async () => {
    setConcessionsLoading(true);
    try {
      const response = await API.get("/fees/concessions");
      setConcessions(response.data.data || []);
    } catch (error) {
      notify.error(error.response?.data?.message || "Failed to load concessions");
    } finally {
      setConcessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== "concessions" || !isAdmin || !canEditFees) return undefined;
    const timer = window.setTimeout(fetchConcessions, 0);
    return () => window.clearTimeout(timer);
  }, [activeTab, canEditFees, fetchConcessions, isAdmin, selectedYearId]);

  useEffect(() => {
    if (!concessionDialogOpen || !concessionSectionId) {
      return undefined;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const response = await API.get("/fees/students", {
          params: {
            classId: concessionSectionId,
            limit: 50,
            ...(concessionStudentSearch.trim() && { search: concessionStudentSearch.trim() }),
          },
        });
        if (active) setConcessionStudents(response.data.data || []);
      } catch (error) {
        if (active) {
          setConcessionStudents([]);
          notify.error(error.response?.data?.message || "Failed to load enrolled students");
        }
      } finally {
        if (active) setConcessionStudentsLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [concessionDialogOpen, concessionSectionId, concessionStudentSearch, selectedYearId]);

  const openConcessionDialog = (item = null) => {
    setEditingConcession(item);
    const studentClass = item?.studentId?.classId;
    setConcessionClassName(studentClass?.className || "");
    setConcessionSectionId(studentClass?._id || "");
    setConcessionStudentSearch("");
    setConcessionStudents([]);
    setConcessionForm(item ? {
      studentId: item.studentId?._id || item.studentId,
      feeHead: item.feeHead || "",
      discountType: item.discountType,
      value: String(item.value),
      reason: item.reason,
      isActive: item.isActive !== false,
    } : {
      studentId: "",
      feeHead: "",
      discountType: "percent",
      value: "",
      reason: "",
      isActive: true,
    });
    setConcessionDialogOpen(true);
  };

  const saveConcession = async (event) => {
    event.preventDefault();
    if (!selectedYear || yearReadOnly) {
      notify.warning(yearReadOnly ? "This academic year is closed and read-only" : "Select an academic year first");
      return false;
    }
    setSavingConcession(true);
    try {
      const payload = {
        ...concessionForm,
        value: Number(concessionForm.value),
      };
      await notify.promise(
        editingConcession
          ? API.put(`/fees/concessions/${editingConcession._id}`, payload)
          : API.post("/fees/concessions", payload),
        {
          loading: editingConcession ? "Updating concession..." : "Adding concession...",
          success: editingConcession ? "Concession updated" : "Concession added",
          error: (error) => error.response?.data?.message || "Unable to save concession",
        },
      );
      setConcessionDialogOpen(false);
      await fetchConcessions();
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to save concession");
      return false;
    } finally {
      setSavingConcession(false);
    }
  };

  const removeConcession = async () => {
    if (!deleteConcession) return;
    setDeletingConcession(true);
    try {
      await notify.promise(API.delete(`/fees/concessions/${deleteConcession._id}`), {
        loading: "Removing concession...",
        success: "Concession removed",
        error: (error) => error.response?.data?.message || "Unable to remove concession",
      });
      setDeleteConcession(null);
      await fetchConcessions();
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to remove concession");
    } finally {
      setDeletingConcession(false);
    }
  };

  useEffect(() => {
    if (!canCreateFeeRecord || !feeModalOpen || !feeSectionId) {
      return undefined;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setStudentsLoading(true);
      try {
        const response = await API.get("/fees/students", {
          params: {
            classId: feeSectionId,
            limit: 50,
            ...(studentSearch.trim() && { search: studentSearch.trim() }),
          },
        });
        if (active) setStudents(response.data.data || []);
      } catch (error) {
        if (active) {
          setStudents([]);
          notify.error(error.response?.data?.message || "Failed to load enrolled students");
        }
      } finally {
        if (active) setStudentsLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [canCreateFeeRecord, feeModalOpen, feeSectionId, studentSearch, selectedYearId]);

  const submitFee = async (event) => {
    event.preventDefault();
    if (!selectedYear || yearReadOnly) {
      notify.warning(yearReadOnly ? "This academic year is closed and read-only" : "Select an academic year first");
      return false;
    }
    setSavingFee(true);
    try {
      await notify.promise(
        API.post("/fees", { ...feeForm, classId: feeSectionId, academicYear: selectedYear.name }),
        {
          loading: "Adding fee...",
          success: "Fee added successfully",
          error: (requestError) => requestError.response?.data?.message || "Failed to add fee",
        },
      );
      setFeeModalOpen(false);
      setFeeForm(initialFeeForm());
      setFeeClassName("");
      setFeeSectionId("");
      setStudentSearch("");
      setLoading(true);
      setPage(1);
      if (page === 1) await fetchFees();
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Failed to add fee");
      return false;
    } finally {
      setSavingFee(false);
    }
  };

  const closeFeeDialog = () => {
    setFeeModalOpen(false);
    setStudents([]);
    setFeeForm(initialFeeForm());
    setFeeClassName("");
    setFeeSectionId("");
    setStudentSearch("");
  };

  const sendFeeReminder = async (fee) => {
    setReminderFeeId(fee._id);
    try {
      await notify.promise(API.post(`/fees/${fee._id}/reminder`), {
        loading: "Sending fee reminder...",
        success: "Fee reminder sent",
        error: (error) => error.response?.data?.message || "Unable to send fee reminder",
      });
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to send fee reminder");
      return false;
    } finally {
      setReminderFeeId("");
    }
  };

  const sendFilteredFeeReminders = async () => {
    setSendingBulkReminders(true);
    try {
      const response = await API.post("/fees/reminders", {
        status: statusFilter,
        ...(classFilter && { classId: classFilter }),
        ...(reviewStatusFilter !== "all" && { reviewStatus: reviewStatusFilter }),
      });
      const { sent = 0, skipped = 0 } = response.data.data || {};
      if (sent) {
        notify.success(`Sent ${sent} fee reminder${sent === 1 ? "" : "s"}${skipped ? `; skipped ${skipped}` : ""}`);
      } else {
        notify.info("No eligible fee records with portal recipients were found");
      }
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to send fee reminders");
      return false;
    } finally {
      setSendingBulkReminders(false);
    }
  };

  const openPaymentForm = (fee) => {
    setPaymentFee(fee);
    const pendingAmount = (fee.paymentSubmissions || [])
      .filter((submission) => submission.status === "pending")
      .reduce((sum, submission) => sum + Number(submission.amount || 0), 0);
    setPaymentForm({ amount: Math.max(0, fee.balance - (canRecordPayments ? 0 : pendingAmount)).toFixed(2), method: "cash", reference: "" });
  };

  const submitPayment = async (event) => {
    event.preventDefault();
    setSavingPayment(true);
    try {
      const isManualSubmission = !canRecordPayments;
      await notify.promise(
        API.post(`/fees/${paymentFee._id}/${isManualSubmission ? "submissions" : "payments"}`, paymentForm),
        {
          loading: "Recording payment...",
          success: isManualSubmission ? "Payment submitted for administrator review" : "Payment recorded successfully",
          error: (requestError) => requestError.response?.data?.message || "Failed to record payment",
        },
      );
      closePaymentDialog();
      setLoading(true);
      await fetchFees();
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Failed to record payment");
      return false;
    } finally {
      setSavingPayment(false);
    }
  };

  const closePaymentDialog = () => {
    setPaymentFee(null);
    setPaymentForm({ amount: "", method: "cash", reference: "" });
  };

  const reviewPayment = async (status) => {
    if (!reviewSubmission) return false;
    if (status === "rejected" && !reviewNote.trim()) {
      notify.error("Add a reason before rejecting this payment");
      return false;
    }
    setSavingReview(true);
    try {
      await notify.promise(
        API.put(`/fees/${reviewSubmission.fee._id}/submissions/${reviewSubmission.submission._id}/review`, { status, reviewNote: reviewNote.trim() }),
        {
          loading: "Reviewing payment...",
          success: `Payment submission ${status}`,
          error: (requestError) => requestError.response?.data?.message || "Unable to review payment",
        },
      );
      setReviewSubmission(null);
      setReviewNote("");
      setLoading(true);
      await fetchFees();
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to review payment");
      return false;
    } finally {
      setSavingReview(false);
    }
  };

  const paymentMaximum = paymentFee
    ? Math.max(0, paymentFee.balance - (canRecordPayments ? 0 : (paymentFee.paymentSubmissions || []).filter((submission) => submission.status === "pending").reduce((sum, submission) => sum + Number(submission.amount || 0), 0)))
    : 0;
  const expandedFee = fees.find((fee) => fee._id === expandedFeeId);

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Fees"
        subtitle="Track fee charges, due dates, balances, and payments."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Fees"]}
        actions={(canCreateFeeRecord || yearReadOnly) && (
          <div className="flex flex-wrap items-center gap-2">
            {yearReadOnly && <Badge variant="neutral">Academic year closed · Read only</Badge>}
            {canCreateFeeRecord && <>
              {canImportFees && <Button variant="outline" disabled={!canAddFeeRecord} onClick={() => setImportOpen(true)}><FaFileImport /> Import fees</Button>}
              <Button disabled={!canAddFeeRecord} onClick={() => setFeeModalOpen(true)}><FaPlus /> Add fee</Button>
            </>}
          </div>
        )}
      />

      {canManageConcessions && (
        <div role="tablist" aria-label="Fee management" className="flex flex-wrap gap-2">
          <Button role="tab" aria-selected={activeTab === "invoices"} variant={activeTab === "invoices" ? "primary" : "outline"} onClick={() => setActiveTab("invoices")}>Invoices</Button>
          <Button role="tab" aria-selected={activeTab === "concessions"} variant={activeTab === "concessions" ? "primary" : "outline"} onClick={() => setActiveTab("concessions")}>Concessions</Button>
        </div>
      )}

      {activeTab === "invoices" && (
        <>
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300"><FaReceipt /></span>
            <div><p className="font-bold text-slate-950 dark:text-white">Fee records</p><p className="text-sm text-slate-500">{canEditFees ? "Filter charges and review manual payments." : "View balances and track submitted payments."}</p></div>
          </div>
          {canSendFeeReminders && <Button variant="outline" disabled={sendingBulkReminders || statusFilter === "paid" || fees.length === 0} onClick={sendFilteredFeeReminders}>
            <FaBell /> {sendingBulkReminders ? "Sending reminders..." : "Remind filtered students"}
          </Button>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select label="Fee status" value={statusFilter} onChange={(event) => { setLoading(true); setStatusFilter(event.target.value); setPage(1); }}>
            <option value="all">All statuses</option><option value="pending">Pending</option><option value="partial">Partially paid</option><option value="overdue">Overdue</option><option value="paid">Paid</option>
          </Select>
          <Select label="Payment review" value={reviewStatusFilter} onChange={(event) => { setLoading(true); setReviewStatusFilter(event.target.value); setPage(1); }}>
            <option value="all">All submissions</option><option value="pending">Awaiting review</option><option value="approved">Approved</option><option value="rejected">Rejected</option>
          </Select>
          {isAdmin && canViewClasses && (
            <Select label="Class" value={classFilter} onChange={(event) => { setLoading(true); setClassFilter(event.target.value); setPage(1); }}>
              <option value="">All classes</option>{classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} - {schoolClass.section}</option>)}
            </Select>
          )}
          <div className="premium-field">
            <span className="premium-field-label">Academic year</span>
            <p className="mt-1.5 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-app-bg)] px-3.5 py-2.5 text-sm text-[var(--color-text)]">{selectedYear?.name || "No academic year selected"}</p>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loading ? <TableSkeleton rows={6} columns={8} /> : fees.length === 0 ? (
          <EmptyState icon={<FaMoneyBillWave />} title="No fee records" description={statusFilter === "all" ? "No fee records found." : "No fee records match this status."} />
        ) : (
          <Table className="min-w-[980px]">
            <TableHead>
              <TableRow><TableCell header>Student</TableCell><TableCell header>Fee</TableCell><TableCell header>Academic year</TableCell><TableCell header>Due date</TableCell><TableCell header>Amount</TableCell><TableCell header>Paid</TableCell><TableCell header>Outstanding</TableCell><TableCell header>Status</TableCell><TableCell header className="text-right">Action</TableCell></TableRow>
            </TableHead>
            <TableBody>
              {fees.map((fee) => {
                const student = fee.studentId;
                const applicant = fee.applicationId;
                const personName = student?.userId?.name || applicant?.childName || "Student";
                const submissions = fee.paymentSubmissions || [];
                const pendingSubmissions = submissions.filter((submission) => submission.status === "pending");
                const pendingAmount = pendingSubmissions.reduce((sum, submission) => sum + Number(submission.amount || 0), 0);
                return (
                  <TableRow key={fee._id}>
                    <TableCell><p className="font-semibold text-slate-900 dark:text-white">{personName}</p><p className="mt-0.5 text-xs text-slate-500">{student?.rollNumber || (applicant ? "Applicant" : "")}{student?.classId ? ` · ${student.classId.className} - ${student.classId.section}` : applicant?.classApplyingFor ? ` · ${applicant.classApplyingFor.className} - ${applicant.classApplyingFor.section}` : ""}</p></TableCell>
                    <TableCell><p className="font-medium">{fee.title}</p>{fee.description && <p className="mt-0.5 max-w-xs truncate text-xs text-slate-500">{fee.description}</p>}</TableCell>
                    <TableCell>{fee.academicYear}</TableCell>
                    <TableCell>{new Date(fee.dueDate).toLocaleDateString()}</TableCell>
                    <TableCell>
                      {fee.concessionAmount > 0 && <p className="text-xs text-muted line-through">{money(fee.grossAmount, fee.currency)}</p>}
                      {fee.concessionAmount > 0 && <p className="text-xs text-success">Discount: −{money(fee.concessionAmount, fee.currency)}</p>}
                      <p className="font-medium">{money(fee.amount, fee.currency)}</p>
                    </TableCell>
                    <TableCell><p>{money(fee.paidAmount, fee.currency)}</p>{(fee.payments.length > 0 || submissions.length > 0) && <button type="button" onClick={() => setExpandedFeeId(expandedFeeId === fee._id ? null : fee._id)} className="mt-1 text-xs font-semibold text-primary-600">Payment details</button>}</TableCell>
                    <TableCell className="font-semibold">{money(fee.balance, fee.currency)}</TableCell>
                    <TableCell><Badge variant={fee.status === "paid" ? "success" : fee.status === "overdue" ? "danger" : fee.status === "partial" ? "warning" : "neutral"}>{fee.status}</Badge>{pendingSubmissions.length > 0 && <p className="mt-1 text-xs text-amber-700">{pendingSubmissions.length} awaiting review</p>}</TableCell>
                    <TableCell>
                      <div className="flex flex-col items-end gap-1.5">
                        {canRecordPayments && pendingSubmissions.length > 0 && <Button size="sm" variant="outline" onClick={() => setExpandedFeeId(fee._id)}>Review {pendingSubmissions.length}</Button>}
                        {canRecordPayments && fee.balance > 0 && <Button size="sm" variant="outline" onClick={() => openPaymentForm(fee)}>Record payment</Button>}
                        {canSendFeeReminders && fee.studentId && fee.balance > 0 && <Button size="sm" variant="outline" disabled={reminderFeeId === fee._id} onClick={() => sendFeeReminder(fee)}><FaBell /> {reminderFeeId === fee._id ? "Sending..." : "Send reminder"}</Button>}
                        {canSubmitPayments && fee.balance > pendingAmount && <Button size="sm" variant="outline" onClick={() => openPaymentForm(fee)}>Submit payment</Button>}
                        {fee.balance <= 0 && <span className="text-xs text-slate-400">Settled</span>}
                        {canSubmitPayments && fee.balance > 0 && pendingAmount >= fee.balance && <span className="text-xs text-amber-700">Under review</span>}
                        {canViewAudit && <Button size="sm" variant="outline" onClick={() => { setDetailFee(fee); setFeeDetailTab("invoice"); }}>Invoice details / history</Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        <footer className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm text-slate-500 dark:border-slate-800">
          <span>Page {page} of {totalPages}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => { setLoading(true); setPage((current) => current - 1); }}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => { setLoading(true); setPage((current) => current + 1); }}>Next</Button>
          </div>
        </footer>
      </Card>
        </>
      )}

      {activeTab === "concessions" && canManageConcessions && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] p-5">
            <div>
              <h2 className="font-semibold text-[var(--color-text)]">Student concessions</h2>
              <p className="mt-1 text-sm text-muted">A concession is a discount for a student (for example sibling discount).</p>
            </div>
            <Button disabled={yearReadOnly || !selectedYear} onClick={() => openConcessionDialog()}><FaPlus /> Add concession</Button>
          </div>
          {concessionsLoading ? <TableSkeleton rows={4} columns={6} /> : concessions.length === 0 ? (
            <EmptyState title="No concessions" description="Add a student discount to apply it automatically to new invoices." />
          ) : (
            <Table className="min-w-[760px]">
              <TableHead><TableRow><TableCell header>Student</TableCell><TableCell header>Fee head</TableCell><TableCell header>Discount</TableCell><TableCell header>Reason</TableCell><TableCell header>Approved by</TableCell><TableCell header>Status</TableCell><TableCell header>Actions</TableCell></TableRow></TableHead>
              <TableBody>{concessions.map((item) => (
                <TableRow key={item._id}>
                  <TableCell><p className="font-semibold">{item.studentId?.userId?.name || "Student"}</p><p className="text-xs text-muted">{item.studentId?.rollNumber || ""}</p></TableCell>
                  <TableCell>{item.feeHead || "Total fee"}</TableCell>
                  <TableCell>{item.discountType === "percent" ? `${item.value}%` : money(item.value)}</TableCell>
                  <TableCell>{item.reason}</TableCell>
                  <TableCell>{item.approvedBy?.name || "—"}</TableCell>
                  <TableCell><Badge variant={item.isActive ? "success" : "neutral"}>{item.isActive ? "Active" : "Inactive"}</Badge></TableCell>
                  <TableCell><div className="flex gap-2"><Button size="sm" variant="outline" aria-label={`Edit concession for ${item.studentId?.userId?.name || "student"}`} onClick={() => openConcessionDialog(item)}><FaEdit /></Button><Button size="sm" variant="danger" aria-label={`Remove concession for ${item.studentId?.userId?.name || "student"}`} onClick={() => setDeleteConcession(item)}><FaTrash /></Button></div></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          )}
        </Card>
      )}

      <FormDialog
        visible={concessionDialogOpen}
        onHide={() => setConcessionDialogOpen(false)}
        title={editingConcession ? "Edit concession" : "Add concession"}
        subtitle="Approve a student discount for the selected academic year."
        size="lg"
        onSubmit={saveConcession}
        saving={savingConcession}
        submitLabel={editingConcession ? "Save changes" : "Save concession"}
      >
        <Select label="Class *" required disabled={Boolean(editingConcession)} value={concessionClassName} onChange={(event) => {
          setConcessionClassName(event.target.value);
          setConcessionSectionId("");
          setConcessionStudents([]);
          setConcessionStudentsLoading(false);
          setConcessionStudentSearch("");
          setConcessionForm((current) => ({ ...current, studentId: "" }));
        }}>
          <option value="">Select class</option>
          {feeClassNames.map((name) => <option key={name} value={name}>{name}</option>)}
        </Select>
        <Select label="Section *" required disabled={Boolean(editingConcession) || !concessionClassName} value={concessionSectionId} onChange={(event) => {
          setConcessionSectionId(event.target.value);
          setConcessionStudents([]);
          setConcessionStudentsLoading(Boolean(event.target.value));
          setConcessionStudentSearch("");
          setConcessionForm((current) => ({ ...current, studentId: "" }));
        }}>
          <option value="">Select section</option>
          {concessionSections.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.section}</option>)}
        </Select>
        <Input label="Search student" value={concessionStudentSearch} disabled={!concessionSectionId} onChange={(event) => {
          setConcessionStudentSearch(event.target.value);
          setConcessionStudents([]);
          setConcessionStudentsLoading(Boolean(concessionSectionId));
        }} placeholder="Name, email, roll number, or admission number" />
        <Select label="Student *" required disabled={!concessionSectionId || concessionStudentsLoading} value={concessionForm.studentId} onChange={(event) => setConcessionForm((current) => ({ ...current, studentId: event.target.value }))}>
          <option value="">{concessionStudentsLoading ? "Loading enrolled students..." : "Select student"}</option>
          {concessionStudents.map((student) => <option key={student._id} value={student._id}>{student.userId?.name} · {student.rollNumber}</option>)}
        </Select>
        <Input label="Fee head (leave blank for total fee)" maxLength={100} value={concessionForm.feeHead} onChange={(event) => setConcessionForm((current) => ({ ...current, feeHead: event.target.value }))} placeholder="e.g. Tuition" />
        <Select label="Discount type *" required value={concessionForm.discountType} onChange={(event) => setConcessionForm((current) => ({ ...current, discountType: event.target.value, value: "" }))}>
          <option value="percent">Percentage</option><option value="fixed">Fixed amount</option>
        </Select>
        <Input label={concessionForm.discountType === "percent" ? "Discount percentage *" : "Discount amount *"} required type="number" min="0.01" max={concessionForm.discountType === "percent" ? 100 : undefined} step="0.01" value={concessionForm.value} onChange={(event) => setConcessionForm((current) => ({ ...current, value: event.target.value }))} />
        <Input label="Reason *" required maxLength={500} value={concessionForm.reason} onChange={(event) => setConcessionForm((current) => ({ ...current, reason: event.target.value }))} placeholder="For example, sibling discount" />
        <div className="premium-field">
          <span className="premium-field-label">Approved by</span>
          <p className="mt-1.5 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-app-bg)] px-3.5 py-2.5 text-sm text-[var(--color-text)]">{user?.name || "Current user"}</p>
        </div>
        {editingConcession && (
          <label className="flex items-center gap-2 text-sm text-[var(--color-text)]">
            <input type="checkbox" checked={concessionForm.isActive} onChange={(event) => setConcessionForm((current) => ({ ...current, isActive: event.target.checked }))} />
            Active for new invoices
          </label>
        )}
      </FormDialog>

      <ConfirmPopup
        visible={Boolean(deleteConcession)}
        onHide={() => setDeleteConcession(null)}
        header="Remove concession?"
        message="Existing invoices keep their saved discount. This concession will no longer apply to new invoices."
        acceptLabel="Remove"
        acceptLoading={deletingConcession}
        accept={removeConcession}
      />

      <FormDialog
        visible={feeModalOpen}
        onHide={closeFeeDialog}
        title="Add fee"
        subtitle="Create a charge and set its due date."
        size="lg"
        onSubmit={submitFee}
        saving={savingFee}
        submitLabel="Save fee"
      >
          <Select
            label="Class *"
            required
            value={feeClassName}
            onChange={(event) => {
              setFeeClassName(event.target.value);
              setFeeSectionId("");
              setStudentSearch("");
              setStudents([]);
              setFeeForm((current) => ({ ...current, studentId: "" }));
            }}
          >
            <option value="">Select class</option>
            {feeClassNames.map((name) => <option key={name} value={name}>{name}</option>)}
          </Select>
          <Select
            label="Section *"
            required
            value={feeSectionId}
            disabled={!feeClassName}
            onChange={(event) => {
              setFeeSectionId(event.target.value);
              setStudents([]);
              setStudentSearch("");
              setFeeForm((current) => ({ ...current, studentId: "" }));
            }}
          >
            <option value="">Select section</option>
            {feeSections.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.section}</option>)}
          </Select>
          <Input
            label="Search student"
            value={studentSearch}
            disabled={!feeSectionId}
            onChange={(event) => setStudentSearch(event.target.value)}
            placeholder="Name, email, roll number, or admission number"
          />
          <Select
            label="Student *"
            required
            value={feeForm.studentId}
            disabled={!feeSectionId || studentsLoading}
            onChange={(event) => setFeeForm((current) => ({ ...current, studentId: event.target.value }))}
          >
            <option value="">{studentsLoading ? "Loading enrolled students..." : "Select student"}</option>
            {students.map((student) => <option key={student._id} value={student._id}>{student.userId?.name} · {student.rollNumber}</option>)}
          </Select>
          <Input label="Fee name *" required maxLength={100} value={feeForm.title} onChange={(event) => setFeeForm({ ...feeForm, title: event.target.value })} placeholder="e.g. Term 1 tuition" />
          <div className="premium-field">
            <span className="premium-field-label">Academic year</span>
            <p className="mt-1.5 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-app-bg)] px-3.5 py-2.5 text-sm text-[var(--color-text)]">{selectedYear?.name || "No academic year selected"}</p>
          </div>
          <Input label="Amount (INR) *" required type="number" min="0.01" step="0.01" value={feeForm.amount} onChange={(event) => setFeeForm({ ...feeForm, amount: event.target.value })} />
          <Input label="Due date *" required type="date" value={feeForm.dueDate} onChange={(event) => setFeeForm({ ...feeForm, dueDate: event.target.value })} />
          <CalendarDateWarning
            date={feeForm.dueDate}
            classId={students.find((student) => String(student._id) === String(feeForm.studentId))?.classId?._id ||
              students.find((student) => String(student._id) === String(feeForm.studentId))?.classId}
            purpose="The fee due date"
          />
          <label className="premium-field md:col-span-2">
            <span className="premium-field-label">Description</span>
            <textarea
              value={feeForm.description}
              onChange={(event) => setFeeForm({ ...feeForm, description: event.target.value })}
              maxLength={1000}
              rows={3}
              className="premium-form-control mt-1.5 w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm"
            />
          </label>
      </FormDialog>

      {importOpen && canImportFees && <FeeImportModal classes={classes} onClose={() => setImportOpen(false)} onComplete={async () => { setImportOpen(false); setLoading(true); setPage(1); await fetchFees(); }} />}

      <FormDialog
        visible={Boolean(paymentFee)}
        onHide={closePaymentDialog}
        title={canRecordPayments ? "Record payment" : "Submit manual payment"}
        subtitle={paymentFee ? `${paymentFee.title} · Available ${money(paymentMaximum, paymentFee.currency)}` : ""}
        size="sm"
        onSubmit={submitPayment}
        saving={savingPayment}
        submitLabel={canRecordPayments ? "Save payment" : "Submit for review"}
      >
        {paymentFee && (
          <>
            {!canRecordPayments && <p className="rounded-[var(--radius-control)] border border-[var(--color-warning)] bg-[rgb(var(--color-warning-soft-rgb))] p-3 text-sm text-[rgb(var(--color-warning-text-rgb))] md:col-span-2">Your payment details will be reviewed by the administrator before the balance changes.</p>}
            <Input label="Payment amount" required type="number" min="0.01" max={paymentMaximum} step="0.01" value={paymentForm.amount} onChange={(event) => setPaymentForm({ ...paymentForm, amount: event.target.value })} />
            <Select label="Payment method" value={paymentForm.method} onChange={(event) => setPaymentForm({ ...paymentForm, method: event.target.value })}>{methods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}</Select>
            <Input label="Reference" maxLength={100} value={paymentForm.reference} onChange={(event) => setPaymentForm({ ...paymentForm, reference: event.target.value })} placeholder="Receipt, cheque, or transaction number" />
          </>
        )}
      </FormDialog>

      <FormDialog
        visible={Boolean(reviewSubmission)}
        onHide={() => { setReviewSubmission(null); setReviewNote(""); }}
        title="Review manual payment"
        subtitle="Approve the submitted payment or reject it with a reason."
        size="sm"
        onSubmit={() => reviewPayment("approved")}
        saving={savingReview}
        submitLabel="Approve payment"
        footer={({ formId, close }) => (
          <div className="flex flex-wrap justify-end gap-2">
            <SecondaryButton onClick={close} disabled={savingReview}>Cancel</SecondaryButton>
            <Button variant="danger" loading={savingReview} onClick={() => reviewPayment("rejected")}>Reject</Button>
            <PrimaryButton type="submit" form={formId} loading={savingReview}>Approve payment</PrimaryButton>
          </div>
        )}
      >
        {reviewSubmission && (
          <>
            <Card className="p-4 md:col-span-2">
              <p className="text-sm"><strong>Student:</strong> {reviewSubmission.fee.studentId?.userId?.name || "Student"}</p>
              <p className="mt-1 text-sm"><strong>Amount:</strong> {money(reviewSubmission.submission.amount, reviewSubmission.fee.currency)}</p>
              <p className="mt-1 text-sm"><strong>Method:</strong> {reviewSubmission.submission.method.replace(/_/g, " ")}</p>
            </Card>
            <div className="md:col-span-2">
              <Input label="Admin review note" value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} maxLength={500} placeholder="Required when rejecting" />
            </div>
          </>
        )}
      </FormDialog>

      <ViewDialog
        visible={Boolean(expandedFee)}
        onHide={() => setExpandedFeeId(null)}
        title={expandedFee?.title || "Fee payment history"}
        subtitle={expandedFee?.studentId?.userId?.name || expandedFee?.applicationId?.childName || "Payment details"}
        size="lg"
        status={expandedFee && <Badge variant={expandedFee.status === "paid" ? "success" : expandedFee.status === "overdue" ? "danger" : "warning"}>{expandedFee.status}</Badge>}
      >
        {expandedFee && (
          <>
            {canSendFeeReminders && expandedFee.balance > 0 && (
              <Button className="md:col-span-2 md:justify-self-start" variant="outline" disabled={reminderFeeId === expandedFee._id} onClick={() => sendFeeReminder(expandedFee)}>
                <FaBell /> {reminderFeeId === expandedFee._id ? "Sending reminder..." : "Send fee reminder"}
              </Button>
            )}
            <div className="grid gap-4 md:col-span-2 md:grid-cols-3">
              {[
                ["Academic year", expandedFee.academicYear],
                ["Invoice amount", money(expandedFee.grossAmount ?? expandedFee.amount, expandedFee.currency)],
                ["Concession discount", `−${money(expandedFee.concessionAmount || 0, expandedFee.currency)}`],
                ["Amount due", money(expandedFee.amount, expandedFee.currency)],
                ["Outstanding", money(expandedFee.balance, expandedFee.currency)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-[var(--radius-control)] border border-[var(--color-border)] p-3">
                  <p className="text-xs text-[var(--color-muted)]">{label}</p>
                  <p className="mt-1 font-semibold text-[var(--color-text)]">{value}</p>
                </div>
              ))}
            </div>
            <section className="md:col-span-2">
              <h3 className="mb-3 font-semibold text-[var(--color-text)]">Confirmed payments</h3>
              {expandedFee.payments.length ? expandedFee.payments.map((payment) => (
                <div key={payment._id} className="mb-2 rounded-[var(--radius-control)] border border-[var(--color-border)] p-3">
                  <p className="font-semibold">{money(payment.amount, expandedFee.currency)} · {payment.method.replace(/_/g, " ")}</p>
                  <p className="mt-1 text-[var(--font-size-muted)] text-[var(--color-muted)]">{new Date(payment.receivedAt).toLocaleString()} {payment.reference ? `· Ref: ${payment.reference}` : ""}</p>
                </div>
              )) : <p className="text-sm text-[var(--color-muted)]">No confirmed payments yet.</p>}
            </section>
            <section className="md:col-span-2">
              <h3 className="mb-3 font-semibold text-[var(--color-text)]">Manual submissions</h3>
              {(expandedFee.paymentSubmissions || []).length ? expandedFee.paymentSubmissions.map((submission) => (
                <div key={submission._id} className="mb-2 rounded-[var(--radius-control)] border border-[var(--color-border)] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="font-semibold">{money(submission.amount, expandedFee.currency)} · {submission.method.replace(/_/g, " ")}</p>
                    <Badge variant={submission.status === "approved" ? "success" : submission.status === "rejected" ? "danger" : "warning"}>{submission.status}</Badge>
                  </div>
                  <p className="mt-1 text-[var(--font-size-muted)] text-[var(--color-muted)]">{submission.reference ? `Ref: ${submission.reference}` : "No reference"} · {new Date(submission.submittedAt).toLocaleString()}</p>
                  {canRecordPayments && submission.status === "pending" && (
                    <Button className="mt-3" size="sm" variant="outline" onClick={() => {
                      setExpandedFeeId(null);
                      setReviewSubmission({ fee: expandedFee, submission });
                      setReviewNote("");
                    }}>Review</Button>
                  )}
                </div>
              )) : <p className="text-sm text-[var(--color-muted)]">No manual submissions.</p>}
            </section>
          </>
        )}
      </ViewDialog>

      <FormDialog
        visible={Boolean(detailFee)}
        onHide={() => setDetailFee(null)}
        title={detailFee?.title || "Invoice details"}
        subtitle={detailFee?.studentId?.userId?.name || detailFee?.applicationId?.childName || "Fee invoice"}
        onSubmit={() => true}
        submitLabel="Close"
        footer={({ close }) => <div className="flex justify-end"><SecondaryButton onClick={close}>Close</SecondaryButton></div>}
        size="lg"
      >
        <div className="md:col-span-2">
          <Tabs
            value={feeDetailTab}
            onChange={setFeeDetailTab}
            tabs={[
              { value: "invoice", label: "Invoice" },
              { value: "history", label: "History" },
            ]}
          />
        </div>
        {feeDetailTab === "history" ? (
          <div className="md:col-span-2"><RecordAuditHistory entityType="Fee" entityId={detailFee?._id} /></div>
        ) : (
          <div className="md:col-span-2 grid gap-3 text-sm sm:grid-cols-2">
            <p><strong>{detailFee?.applicationId ? "Applicant" : "Student"}:</strong> {detailFee?.studentId?.userId?.name || detailFee?.applicationId?.childName || "—"}</p>
            <p><strong>Class:</strong> {detailFee?.studentId?.classId?.className || "—"} {detailFee?.studentId?.classId?.section || ""}</p>
            <p><strong>Academic year:</strong> {detailFee?.academicYear || "—"}</p>
            <p><strong>Due date:</strong> {detailFee?.dueDate ? new Date(detailFee.dueDate).toLocaleDateString() : "—"}</p>
            <p><strong>Amount:</strong> {detailFee ? money(detailFee.amount, detailFee.currency) : "—"}</p>
            <p><strong>Status:</strong> {detailFee?.status || "—"}</p>
            <p className="sm:col-span-2"><strong>Description:</strong> {detailFee?.description || "—"}</p>
          </div>
        )}
      </FormDialog>
    </section>
  );
}
