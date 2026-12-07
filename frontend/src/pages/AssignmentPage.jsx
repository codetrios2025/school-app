import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { FiBookOpen, FiClock, FiFileText, FiPlus, FiUsers } from "react-icons/fi";
import API from "../services/api";
import FormDialog from "../components/UI/FormDialog";
import Input from "../components/UI/Input";
import { EntityNameInput } from "../components/UI/ValidatedInputs";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import PrimaryButton from "../components/UI/PrimaryButton";
import Select from "../components/UI/Select";
import StatCard from "../components/UI/StatCard";
import ViewDialog from "../components/UI/ViewDialog";
import { DateCell, PersonCell, StatusBadge } from "../components/UI/tableTemplates";
import { notify } from "../utils/toast.jsx";
import { usePermission } from "../features/auth/permissions";
import CalendarDateWarning from "../components/CalendarDateWarning";

const EMPTY_FORM = {
  title: "",
  description: "",
  classId: "",
  subjectId: "",
  dueDate: "",
  allowLateSubmission: false,
  allowMarkAsDone: false,
  maxMarks: "",
};
const optionData = (response) =>
  Array.isArray(response?.data?.data) ? response.data.data : [];
const classLabel = (schoolClass) =>
  schoolClass ? `${schoolClass.className} · ${schoolClass.section}` : "Class unavailable";
const statusFor = (assignment) =>
  assignment.status || (new Date(assignment.dueDate).getTime() < Date.now() ? "overdue" : "active");

export default function AssignmentPage() {
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const selectedYearId = useSelector((state) => state.academicYear.selectedYearId);
  const selectedYear = useSelector((state) =>
    state.academicYear.years.find((year) => year._id === selectedYearId),
  );
  const yearReadOnly = selectedYear?.status === "closed";
  const isTeacher = user?.role === "teacher";
  const userId = user?._id || user?.id || "";
  const canCreate = usePermission("assignments", "create") && !yearReadOnly;
  const canEdit = usePermission("assignments", "edit") && !yearReadOnly;
  const canDelete = usePermission("assignments", "delete") && !yearReadOnly;
  const [assignments, setAssignments] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [classFilter, setClassFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [removeAttachment, setRemoveAttachment] = useState(false);

  const classes = useMemo(() => {
    const byId = new Map();
    mappings.forEach((mapping) => {
      if (mapping.classId?._id) byId.set(String(mapping.classId._id), mapping.classId);
    });
    return [...byId.values()].sort((left, right) =>
      classLabel(left).localeCompare(classLabel(right)),
    );
  }, [mappings]);

  const subjects = useMemo(
    () => [...new Map(mappings
      .filter((mapping) => String(mapping.classId?._id) === String(form.classId))
      .map((mapping) => mapping.subjectId)
      .filter((subject) => subject?._id)
      .map((subject) => [String(subject._id), subject])).values()],
    [form.classId, mappings],
  );

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    try {
      const response = await API.get("/portal/assignments/manage");
      setAssignments(optionData(response));
      setPageError("");
    } catch (error) {
      const message = error.response?.data?.message || "Unable to load classwork";
      setPageError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const timeoutId = window.setTimeout(() => {
      setOptionsLoading(true);
      API.get("/portal/assignments/options")
        .then((response) => {
          if (active) setMappings(optionData(response));
        })
        .catch((error) => {
          if (!active) return;
          const message = error.response?.data?.message || "Unable to load class and subject options";
          setPageError(message);
          notify.error(message);
        })
        .finally(() => {
          if (active) setOptionsLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [selectedYearId]);

  useEffect(() => {
    const timeoutId = window.setTimeout(loadAssignments, 0);
    return () => window.clearTimeout(timeoutId);
  }, [loadAssignments, refresh, selectedYearId]);

  const visibleAssignments = useMemo(
    () => assignments.filter((assignment) => {
      if (classFilter && String(assignment.classId?._id) !== classFilter) return false;
      if (statusFilter && statusFor(assignment) !== statusFilter) return false;
      return true;
    }),
    [assignments, classFilter, statusFilter],
  );

  const stats = useMemo(() => ({
    total: assignments.length,
    upcoming: assignments.filter((assignment) => statusFor(assignment) === "active").length,
    overdue: assignments.filter((assignment) => statusFor(assignment) === "overdue").length,
    classes: new Set(assignments.map((assignment) => assignment.classId?._id).filter(Boolean)).size,
  }), [assignments]);

  const closeDialog = () => {
    setDialogOpen(false);
    setEditing(null);
    const classId = classes.length === 1 ? String(classes[0]._id) : "";
    const classSubjects = mappings.filter((mapping) =>
      String(mapping.classId?._id) === classId && mapping.subjectId?._id);
    const uniqueSubjects = [...new Set(classSubjects.map((mapping) => String(mapping.subjectId._id)))];
    setForm({
      ...EMPTY_FORM,
      classId,
      subjectId: uniqueSubjects.length === 1 ? uniqueSubjects[0] : "",
    });
    setAttachmentFile(null);
    setRemoveAttachment(false);
  };

  const openCreate = () => {
    if (!selectedYearId || yearReadOnly) {
      notify.warning(yearReadOnly ? "This academic year is closed and read-only" : "Select an academic year first");
      return;
    }
    if (!classes.length) {
      notify.warning("Assign subjects to a class first in Classes > Subjects");
      return;
    }
    setEditing(null);
    setForm(EMPTY_FORM);
    setAttachmentFile(null);
    setRemoveAttachment(false);
    setDialogOpen(true);
  };

  const openEdit = (assignment) => {
    setViewing(null);
    setEditing(assignment);
    setForm({
      title: assignment.title || "",
      description: assignment.description || "",
      classId: assignment.classId?._id || "",
      subjectId: assignment.subjectId?._id || "",
      dueDate: assignment.dueDate ? new Date(assignment.dueDate).toISOString().slice(0, 10) : "",
      allowLateSubmission: Boolean(assignment.allowLateSubmission),
      allowMarkAsDone: Boolean(assignment.allowMarkAsDone),
      maxMarks: assignment.maxMarks ?? "",
    });
    setAttachmentFile(null);
    setRemoveAttachment(false);
    setDialogOpen(true);
  };

  const submitClasswork = async () => {
    if (!form.classId || !form.subjectId || !form.title.trim() || !form.dueDate) {
      notify.error("Complete the required classwork fields");
      return false;
    }
    const payload = new FormData();
    Object.entries(form).forEach(([key, value]) => payload.append(key, value));
    payload.append("removeAttachment", String(removeAttachment));
    if (attachmentFile) payload.append("attachment", attachmentFile);

    setSaving(true);
    try {
      if (editing) {
        await API.put(`/portal/assignments/${editing._id}`, payload);
        notify.success("Classwork updated");
      } else {
        await API.post("/portal/assignments", payload);
        notify.success("Classwork added");
      }
      closeDialog();
      setRefresh((value) => value + 1);
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to save classwork");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const deleteClasswork = async (assignment) => {
    try {
      await API.delete(`/portal/assignments/${assignment._id}`);
      notify.success("Classwork deleted");
      setRefresh((value) => value + 1);
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to delete classwork");
      return false;
    }
  };

  const downloadAttachment = async (assignment, portal = false) => {
    try {
      const endpoint = portal
        ? `/portal/assignments/${assignment._id}/attachment`
        : `/portal/assignments/manage/${assignment._id}/attachment`;
      const response = await API.get(endpoint, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = assignment.attachment?.originalName || "classwork-attachment";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to download attachment");
    }
  };

  const columns = useMemo(() => [
    {
      field: "title",
      header: "Classwork",
      body: (assignment) => (
        <div className="min-w-[12rem]">
          <p className="font-semibold text-[var(--color-text)]">{assignment.title}</p>
          {assignment.description && <p className="mt-1 line-clamp-1 text-xs text-muted">{assignment.description}</p>}
        </div>
      ),
      style: { minWidth: "15rem" },
    },
    {
      field: "classId.className",
      header: "Class & section",
      body: (assignment) => classLabel(assignment.classId),
      style: { minWidth: "9rem" },
    },
    {
      field: "subjectId.name",
      header: "Subject",
      body: (assignment) => assignment.subjectId?.name || "—",
      style: { minWidth: "8rem" },
    },
    {
      field: "teacherId.name",
      header: "Teacher",
      body: (assignment) => <PersonCell name={assignment.teacherId?.name || assignment.createdBy?.name || user?.name || "Teacher"} />,
      style: { minWidth: "10rem" },
    },
    {
      field: "dueDate",
      header: "Due date",
      body: (assignment) => <DateCell value={assignment.dueDate} />,
      style: { minWidth: "8rem" },
    },
    {
      field: "submittedCount",
      header: "Submitted",
      body: (assignment) => (
        <span className="tabular-nums text-[var(--color-text)]">
          {assignment.submittedCount ?? 0} / {assignment.totalStudents ?? 0}
        </span>
      ),
      style: { minWidth: "8rem" },
    },
    {
      field: "status",
      header: "Status",
      body: (assignment) => <StatusBadge status={statusFor(assignment)} />,
      style: { minWidth: "7rem" },
    },
    {
      field: "submissions",
      header: "Submissions",
      body: (assignment) => (
        <PrimaryButton
          className="min-h-9 px-3 py-1.5 text-xs"
          onClick={() => navigate(`/assignments/${assignment._id}/submissions`)}
        >
          Submissions
        </PrimaryButton>
      ),
      sortable: false,
      style: { minWidth: "9rem" },
    },
  ], [navigate, user?.name]);

  const rowActions = useMemo(() => ({
    getLabel: (assignment) => assignment.title,
    view: (assignment) => setViewing(assignment),
    edit: canEdit ? openEdit : undefined,
    delete: canDelete ? deleteClasswork : undefined,
    canEdit: (assignment) => canEdit && (!isTeacher || String(assignment.createdBy?._id) === String(userId)),
    canDelete: (assignment) => canDelete && (!isTeacher || String(assignment.createdBy?._id) === String(userId)),
  }), [canDelete, canEdit, isTeacher, userId]);

  const setField = (field, value) =>
    setForm((current) => ({ ...current, [field]: value }));

  return (
    <section className="space-y-6">
      <PageHeader
        title="Assignments"
        description="Create and manage classwork for students and parents."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Assignments"]}
        actions={canCreate && (
          <PrimaryButton icon={<FiPlus aria-hidden="true" />} onClick={openCreate}>
            Add Classwork
          </PrimaryButton>
        )}
      />

      {yearReadOnly && (
        <p role="status" className="rounded-card border border-[var(--color-border)] bg-[var(--color-app-bg)] px-4 py-3 text-sm text-muted">
          This academic year is closed. Classwork is read-only.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total classwork" value={stats.total} icon={<FiBookOpen />} loading={loading} />
        <StatCard label="Upcoming" value={stats.upcoming} icon={<FiClock />} loading={loading} />
        <StatCard label="Overdue" value={stats.overdue} icon={<FiFileText />} loading={loading} />
        <StatCard label="Classes" value={stats.classes} icon={<FiUsers />} loading={loading} />
      </div>

      <PremiumDataTable
        permissionModule="assignments"
        columns={columns}
        data={visibleAssignments}
        loading={loading || optionsLoading}
        error={pageError}
        onRetry={() => {
          setRefresh((value) => value + 1);
          setPageError("");
        }}
        title="Classwork"
        subtitle="Classwork appears in the student and parent portal for its class and academic year."
        searchPlaceholder="Search classwork"
        filters={(
          <div className="flex flex-wrap gap-2">
            <Select aria-label="Filter by class" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
              <option value="">All classes</option>
              {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>)}
            </Select>
            <Select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="overdue">Overdue</option>
              <option value="closed">Closed</option>
            </Select>
          </div>
        )}
        onAdd={canCreate ? openCreate : undefined}
        addLabel="Add Classwork"
        rowActions={rowActions}
        emptyTitle="No classwork yet"
        emptyMessage="Create classwork with a class, mapped subject, and due date to show it in the student and parent portal."
      />

      <FormDialog
        visible={dialogOpen}
        onHide={closeDialog}
        title={editing ? "Edit classwork" : "Add classwork"}
        subtitle="Choose a class and one of its assigned subjects."
        size="lg"
        onSubmit={submitClasswork}
        saving={saving}
        submitLabel={editing ? "Save changes" : "Add Classwork"}
        submitDisabled={optionsLoading || !classes.length}
      >
        {!classes.length && !optionsLoading && (
          <p role="status" className="rounded-control border border-[var(--color-border)] bg-[var(--color-app-bg)] p-3 text-sm text-muted md:col-span-2">
            Assign subjects to a class first in Classes &gt; Subjects.
          </p>
        )}
        <EntityNameInput
          label="Title *"
          required
          value={form.title}
          onChange={(event) => setField("title", event.target.value)}
          placeholder="e.g. Fractions practice"
        />
        <Input
          label="Due date *"
          required
          type="date"
          value={form.dueDate}
          onChange={(event) => setField("dueDate", event.target.value)}
        />
        <CalendarDateWarning date={form.dueDate} classId={form.classId} purpose="The assignment due date" />
        <Select
          label="Class *"
          required
          value={form.classId}
          disabled={optionsLoading}
          onChange={(event) => setForm((current) => ({ ...current, classId: event.target.value, subjectId: "" }))}
        >
          <option value="">Select class</option>
          {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>)}
        </Select>
        <Select
          label="Subject *"
          required
          value={form.subjectId}
          disabled={!form.classId || optionsLoading}
          onChange={(event) => setField("subjectId", event.target.value)}
        >
          <option value="">Select mapped subject</option>
          {subjects.map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
        </Select>
        <Input
          label="Maximum marks (optional)"
          type="number"
          min="0"
          value={form.maxMarks}
          onChange={(event) => setField("maxMarks", event.target.value)}
        />
        <div className="space-y-3 self-center">
          <label className="flex items-center gap-2 text-sm text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={form.allowLateSubmission}
              onChange={(event) => setField("allowLateSubmission", event.target.checked)}
              className="h-4 w-4 accent-primary-600"
            />
            Allow late submissions
          </label>
          <label className="flex items-center gap-2 text-sm text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={form.allowMarkAsDone}
              onChange={(event) => setField("allowMarkAsDone", event.target.checked)}
              className="h-4 w-4 accent-primary-600"
            />
            Allow “Mark as done”
          </label>
        </div>
        <label className="premium-field block md:col-span-2" htmlFor="classwork-description">
          <span className="premium-field-label mb-1.5 block">Description / instructions</span>
          <textarea
            id="classwork-description"
            value={form.description}
            maxLength={4000}
            rows={4}
            className="premium-form-control mt-1.5 w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm"
            onChange={(event) => setField("description", event.target.value)}
          />
        </label>
        <label className="premium-field block md:col-span-2" htmlFor="classwork-attachment">
          <span className="premium-field-label mb-1.5 block">Optional attachment (PDF, JPG, PNG, or WebP; up to 10 MB)</span>
          {editing?.attachment?.originalName && !removeAttachment && (
            <span className="mb-2 block text-sm text-muted">Current file: {editing.attachment.originalName}</span>
          )}
          <input
            id="classwork-attachment"
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            className="premium-form-control w-full rounded-[var(--radius-control)] border p-2 text-sm"
            onChange={(event) => {
              setAttachmentFile(event.target.files?.[0] || null);
              if (event.target.files?.[0]) setRemoveAttachment(false);
            }}
          />
          {editing?.attachment?.filename && (
            <span className="mt-2 flex items-center gap-2 text-sm text-muted">
              <input
                id="remove-classwork-attachment"
                type="checkbox"
                checked={removeAttachment}
                onChange={(event) => setRemoveAttachment(event.target.checked)}
              />
              <label htmlFor="remove-classwork-attachment">Remove current attachment</label>
            </span>
          )}
        </label>
      </FormDialog>

      <ViewDialog
        visible={Boolean(viewing)}
        onHide={() => setViewing(null)}
        title={viewing?.title || "Classwork"}
        subtitle={viewing ? `${classLabel(viewing.classId)} · ${viewing.subjectId?.name || "Subject"}` : ""}
        status={viewing && <StatusBadge status={statusFor(viewing)} />}
        onEdit={canEdit ? () => openEdit(viewing) : undefined}
      >
        {viewing && (
          <>
            <div className="rounded-control border border-[var(--color-border)] p-3">
              <p className="text-xs text-muted">Due date</p>
              <p className="mt-1 text-sm font-medium text-[var(--color-text)]"><DateCell value={viewing.dueDate} /></p>
            </div>
            <div className="rounded-control border border-[var(--color-border)] p-3">
              <p className="text-xs text-muted">Teacher</p>
              <p className="mt-1 text-sm font-medium text-[var(--color-text)]">{viewing.teacherId?.name || viewing.createdBy?.name || "Teacher"}</p>
            </div>
            <div className="md:col-span-2">
              <h3 className="font-semibold text-[var(--color-text)]">Instructions</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{viewing.description || "No additional instructions."}</p>
            </div>
            {viewing.attachment?.filename && (
              <div className="md:col-span-2">
                <PrimaryButton onClick={() => downloadAttachment(viewing)}>
                  Download {viewing.attachment.originalName || "attachment"}
                </PrimaryButton>
              </div>
            )}
          </>
        )}
      </ViewDialog>
    </section>
  );
}
