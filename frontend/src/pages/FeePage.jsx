import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { FaFileImport, FaMoneyBillWave, FaPlus, FaReceipt } from "react-icons/fa";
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
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import { notify } from "../utils/toast.jsx";
import { Table, TableHead, TableBody, TableRow, TableCell, TableSkeleton } from "../components/UI";
import { usePermission } from "../features/auth/permissions";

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
const initialFeeForm = () => ({ studentId: "", title: "", academicYear: "", amount: "", dueDate: "", description: "" });

export default function FeePage() {
  const user = useSelector((state) => state.auth.user);
  const canCreateFees = usePermission("fees", "create");
  const canEditFees = usePermission("fees", "edit");
  const canViewClasses = usePermission("classes", "view");
  const isAdmin = user?.role === "admin";
  const canCreateFeeRecord = isAdmin && canCreateFees;
  const canImportFees = canCreateFeeRecord && canEditFees;
  const canRecordPayments = isAdmin && canEditFees;
  const canSubmitPayments =
    ["student", "parent"].includes(user?.role) && canCreateFees;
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
  const [academicYearFilter, setAcademicYearFilter] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [feeForm, setFeeForm] = useState(initialFeeForm);
  const [paymentForm, setPaymentForm] = useState({ amount: "", method: "cash", reference: "" });
  const [savingFee, setSavingFee] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const [savingReview, setSavingReview] = useState(false);

  const fetchFees = useCallback(async () => {
    try {
      const response = await API.get("/fees", {
        params: {
          page,
          limit: 10,
          ...(statusFilter !== "all" && { status: statusFilter }),
          ...(reviewStatusFilter !== "all" && { reviewStatus: reviewStatusFilter }),
          ...(classFilter && { classId: classFilter }),
          ...(academicYearFilter.trim() && { academicYear: academicYearFilter.trim() }),
        },
      });
      setFees(response.data.data || []);
      setTotalPages(Math.max(1, response.data.totalPages || 1));
    } catch (error) {
      notify.error(error.response?.data?.message || "Failed to load fees");
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, reviewStatusFilter, classFilter, academicYearFilter]);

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
            ...(academicYearFilter.trim() && { academicYear: academicYearFilter.trim() }),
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
  }, [page, statusFilter, reviewStatusFilter, classFilter, academicYearFilter]);

  useEffect(() => {
    if (!canCreateFeeRecord) return;
    API.get("/fees/students", { params: { limit: 500 } })
      .then((response) => setStudents(response.data.data || []))
      .catch((error) => notify.error(error.response?.data?.message || "Failed to load students"));
  }, [canCreateFeeRecord]);

  useEffect(() => {
    if (!isAdmin || !canViewClasses) return;
    API.get("/classes", { params: { page: 1, limit: 100 } })
      .then((response) => setClasses(response.data.data || []))
      .catch((error) => notify.error(error.response?.data?.message || "Failed to load classes"));
  }, [isAdmin, canViewClasses]);

  const submitFee = async (event) => {
    event.preventDefault();
    setSavingFee(true);
    try {
      await notify.promise(
        API.post("/fees", feeForm),
        {
          loading: "Adding fee...",
          success: "Fee added successfully",
          error: (requestError) => requestError.response?.data?.message || "Failed to add fee",
        },
      );
      setFeeModalOpen(false);
      setFeeForm(initialFeeForm());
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
    setFeeForm(initialFeeForm());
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
        actions={canCreateFeeRecord && (
          <div className="flex flex-wrap gap-2">
            {canImportFees && <Button variant="outline" onClick={() => setImportOpen(true)}><FaFileImport /> Import fees</Button>}
            <Button onClick={() => setFeeModalOpen(true)}><FaPlus /> Add fee</Button>
          </div>
        )}
      />

      <Card className="p-5">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300"><FaReceipt /></span>
          <div><p className="font-bold text-slate-950 dark:text-white">Fee records</p><p className="text-sm text-slate-500">{canEditFees ? "Filter charges and review manual payments." : "View balances and track submitted payments."}</p></div>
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
          {isAdmin && <Input label="Academic year" value={academicYearFilter} onChange={(event) => { setLoading(true); setAcademicYearFilter(event.target.value); setPage(1); }} placeholder="e.g. 2026-2027" />}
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
                const submissions = fee.paymentSubmissions || [];
                const pendingSubmissions = submissions.filter((submission) => submission.status === "pending");
                const pendingAmount = pendingSubmissions.reduce((sum, submission) => sum + Number(submission.amount || 0), 0);
                return (
                  <TableRow key={fee._id}>
                    <TableCell><p className="font-semibold text-slate-900 dark:text-white">{student?.userId?.name || "Student"}</p><p className="mt-0.5 text-xs text-slate-500">{student?.rollNumber || ""}{student?.classId ? ` · ${student.classId.className} - ${student.classId.section}` : ""}</p></TableCell>
                    <TableCell><p className="font-medium">{fee.title}</p>{fee.description && <p className="mt-0.5 max-w-xs truncate text-xs text-slate-500">{fee.description}</p>}</TableCell>
                    <TableCell>{fee.academicYear}</TableCell>
                    <TableCell>{new Date(fee.dueDate).toLocaleDateString()}</TableCell>
                    <TableCell>{money(fee.amount, fee.currency)}</TableCell>
                    <TableCell><p>{money(fee.paidAmount, fee.currency)}</p>{(fee.payments.length > 0 || submissions.length > 0) && <button type="button" onClick={() => setExpandedFeeId(expandedFeeId === fee._id ? null : fee._id)} className="mt-1 text-xs font-semibold text-primary-600">Payment details</button>}</TableCell>
                    <TableCell className="font-semibold">{money(fee.balance, fee.currency)}</TableCell>
                    <TableCell><Badge variant={fee.status === "paid" ? "success" : fee.status === "overdue" ? "danger" : fee.status === "partial" ? "warning" : "neutral"}>{fee.status}</Badge>{pendingSubmissions.length > 0 && <p className="mt-1 text-xs text-amber-700">{pendingSubmissions.length} awaiting review</p>}</TableCell>
                    <TableCell>
                      <div className="flex flex-col items-end gap-1.5">
                        {canRecordPayments && pendingSubmissions.length > 0 && <Button size="sm" variant="outline" onClick={() => setExpandedFeeId(fee._id)}>Review {pendingSubmissions.length}</Button>}
                        {canRecordPayments && fee.balance > 0 && <Button size="sm" variant="outline" onClick={() => openPaymentForm(fee)}>Record payment</Button>}
                        {canSubmitPayments && fee.balance > pendingAmount && <Button size="sm" variant="outline" onClick={() => openPaymentForm(fee)}>Submit payment</Button>}
                        {fee.balance <= 0 && <span className="text-xs text-slate-400">Settled</span>}
                        {canSubmitPayments && fee.balance > 0 && pendingAmount >= fee.balance && <span className="text-xs text-amber-700">Under review</span>}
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
          <Select label="Student *" required value={feeForm.studentId} onChange={(event) => setFeeForm({ ...feeForm, studentId: event.target.value })}><option value="">Select student</option>{students.map((student) => <option key={student._id} value={student._id}>{student.userId?.name} · {student.rollNumber}</option>)}</Select>
          <Input label="Fee name *" required maxLength={100} value={feeForm.title} onChange={(event) => setFeeForm({ ...feeForm, title: event.target.value })} placeholder="e.g. Term 1 tuition" />
          <Input label="Academic year *" required maxLength={20} value={feeForm.academicYear} onChange={(event) => setFeeForm({ ...feeForm, academicYear: event.target.value })} placeholder="e.g. 2026-2027" />
          <Input label="Amount (INR) *" required type="number" min="0.01" step="0.01" value={feeForm.amount} onChange={(event) => setFeeForm({ ...feeForm, amount: event.target.value })} />
          <Input label="Due date *" required type="date" value={feeForm.dueDate} onChange={(event) => setFeeForm({ ...feeForm, dueDate: event.target.value })} />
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
        subtitle={expandedFee?.studentId?.userId?.name || "Payment details"}
        size="lg"
        status={expandedFee && <Badge variant={expandedFee.status === "paid" ? "success" : expandedFee.status === "overdue" ? "danger" : "warning"}>{expandedFee.status}</Badge>}
      >
        {expandedFee && (
          <>
            <div className="grid gap-4 md:col-span-2 md:grid-cols-3">
              {[
                ["Academic year", expandedFee.academicYear],
                ["Total amount", money(expandedFee.amount, expandedFee.currency)],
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
    </section>
  );
}
