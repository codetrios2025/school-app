import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { FiDownload, FiLock } from "react-icons/fi";
import API from "../services/api";
import { notify } from "../utils/toast.jsx";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import FormDialog from "../components/UI/FormDialog";
import Input from "../components/UI/Input";
import PrimaryButton from "../components/UI/PrimaryButton";
import Select from "../components/UI/Select";
import { StatusBadge as TableStatusBadge } from "../components/UI/tableTemplates";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import { PersonCell } from "../components/UI/tableTemplates";
import { usePermission } from "../features/auth/permissions";

const EMPTY_REVIEW = { marks: "", teacherComment: "" };

export default function AssignmentSubmissionsPage() {
  const { id } = useParams();
  const canEdit = usePermission("assignments", "edit");
  const [assignment, setAssignment] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewForm, setReviewForm] = useState(EMPTY_REVIEW);
  const [saving, setSaving] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    try {
      const response = await API.get(`/portal/assignments/manage/${id}/submissions`);
      setAssignment(response.data.data.assignment);
      setSubmissions(response.data.data.submissions || []);
      setPageError("");
    } catch (error) {
      const message = error.response?.data?.message || "Unable to load assignment submissions";
      setPageError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const timeoutId = window.setTimeout(loadSubmissions, 0);
    return () => window.clearTimeout(timeoutId);
  }, [loadSubmissions, refresh]);

  const visibleSubmissions = useMemo(
    () => submissions.filter((submission) => !statusFilter || submission.status === statusFilter),
    [submissions, statusFilter],
  );

  const openReview = useCallback((submission) => {
    setReviewTarget(submission);
    setReviewForm({
      marks: submission.marks ?? "",
      teacherComment: submission.teacherComment || "",
    });
  }, []);

  const submitReview = async () => {
    setSaving(true);
    try {
      await API.put(
        `/portal/assignments/manage/${id}/submissions/${reviewTarget.studentId}/review`,
        reviewForm,
      );
      notify.success("Submission reviewed");
      setReviewTarget(null);
      setRefresh((value) => value + 1);
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to review submission");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const downloadAttachment = useCallback(async (submission, attachment) => {
    try {
      const response = await API.get(
        `/portal/assignments/manage/${id}/submissions/${submission.studentId}/attachment/${encodeURIComponent(attachment.filename)}`,
        { responseType: "blob" },
      );
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.originalName || "submission";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to download submission attachment");
    }
  }, [id]);

  const closeAssignment = async () => {
    try {
      await API.patch(`/portal/assignments/manage/${id}/close`);
      notify.success("Assignment closed");
      setConfirmClose(false);
      setRefresh((value) => value + 1);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to close assignment");
    }
  };

  const columns = useMemo(() => [
    {
      field: "name",
      header: "Student",
      body: (submission) => <PersonCell name={submission.name} subtext={submission.admissionNo || submission.rollNumber} />,
      style: { minWidth: "12rem" },
    },
    {
      field: "status",
      header: "Status",
      body: (submission) => <TableStatusBadge status={submission.status} />,
      style: { minWidth: "8rem" },
    },
    {
      field: "submittedAt",
      header: "Submitted",
      body: (submission) => submission.submittedAt ? new Date(submission.submittedAt).toLocaleString() : "—",
      style: { minWidth: "12rem" },
    },
    {
      field: "text",
      header: "Response",
      body: (submission) => <span className="block max-w-xs whitespace-pre-wrap break-words">{submission.text || "—"}</span>,
      style: { minWidth: "14rem" },
    },
    {
      field: "attachments",
      header: "Attachments",
      body: (submission) => submission.attachments?.length
        ? <div className="flex flex-col items-start gap-1">{submission.attachments.map((file) => (
            <button key={file.filename} type="button" className="inline-flex items-center gap-1 text-sm font-medium text-[var(--color-primary)] hover:underline" onClick={() => downloadAttachment(submission, file)}>
              <FiDownload aria-hidden="true" /> {file.originalName}
            </button>
          ))}</div>
        : "—",
      style: { minWidth: "12rem" },
    },
    {
      field: "marks",
      header: "Marks",
      body: (submission) => submission.marks ?? "—",
      style: { minWidth: "5rem" },
    },
    {
      field: "teacherComment",
      header: "Teacher comment",
      body: (submission) => <span className="block max-w-xs whitespace-pre-wrap break-words">{submission.teacherComment || "—"}</span>,
      style: { minWidth: "12rem" },
    },
    {
      field: "actions",
      header: "Actions",
      body: (submission) => canEdit && submission.submissionId && submission.status !== "reviewed"
        ? <PrimaryButton className="min-h-9 px-3 py-1.5 text-xs" onClick={() => openReview(submission)}>Mark reviewed</PrimaryButton>
        : "—",
      sortable: false,
      style: { minWidth: "10rem" },
    },
  ], [canEdit, downloadAttachment, openReview]);

  return (
    <section className="space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Assignment submissions"
        description={assignment ? `${assignment.title} · ${submissions.filter((item) => item.status !== "pending").length} / ${submissions.length} submitted` : "Review student work."}
        breadcrumbs={[
          { label: "Dashboard", to: "/dashboard" },
          { label: "Assignments", to: "/assignments" },
          "Submissions",
        ]}
        actions={canEdit && assignment?.status !== "closed" && (
          <PrimaryButton icon={<FiLock aria-hidden="true" />} onClick={() => setConfirmClose(true)}>
            Close assignment
          </PrimaryButton>
        )}
      />
      {assignment?.status === "closed" && (
        <p role="status" className="rounded-card border border-[var(--color-border)] bg-[var(--color-app-bg)] px-4 py-3 text-sm text-muted">
          This assignment is closed. Students can no longer submit work.
        </p>
      )}
      <PremiumDataTable
        permissionModule="assignments"
        columns={columns}
        data={visibleSubmissions}
        loading={loading}
        error={pageError}
        onRetry={loadSubmissions}
        title="Students"
        subtitle="Review submissions for every student enrolled in this class and academic year."
        searchPlaceholder="Search students"
        filters={(
          <Select aria-label="Filter submissions by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="submitted">Submitted</option>
            <option value="late">Late</option>
            <option value="reviewed">Reviewed</option>
          </Select>
        )}
        emptyTitle="No students found"
        emptyMessage="Students enrolled in this class for the selected year will appear here."
      />

      <FormDialog
        visible={Boolean(reviewTarget)}
        onHide={() => setReviewTarget(null)}
        title="Review submission"
        subtitle={reviewTarget?.name}
        onSubmit={submitReview}
        saving={saving}
        submitLabel="Mark reviewed"
      >
        {assignment?.maxMarks != null && (
          <Input
            label={`Marks (out of ${assignment.maxMarks})`}
            type="number"
            min="0"
            max={assignment.maxMarks}
            value={reviewForm.marks}
            onChange={(event) => setReviewForm((current) => ({ ...current, marks: event.target.value }))}
          />
        )}
        <label className="premium-field block md:col-span-2" htmlFor="assignment-review-comment">
          <span className="premium-field-label mb-1.5 block">Teacher comment</span>
          <textarea
            id="assignment-review-comment"
            maxLength={4000}
            rows={4}
            value={reviewForm.teacherComment}
            onChange={(event) => setReviewForm((current) => ({ ...current, teacherComment: event.target.value }))}
            className="premium-form-control w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm"
          />
        </label>
      </FormDialog>

      <ConfirmPopup
        visible={confirmClose}
        onHide={() => setConfirmClose(false)}
        header="Close assignment?"
        message="Students will no longer be able to submit this assignment."
        acceptLabel="Close assignment"
        accept={closeAssignment}
      />
    </section>
  );
}
