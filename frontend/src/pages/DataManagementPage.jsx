import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { FiArchive, FiDownload, FiRefreshCw, FiShield } from "react-icons/fi";
import API from "../services/api";
import {
  ConfirmPopup,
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
import { notify } from "../utils/toast.jsx";

const DATASETS = [
  ["students", "Students"],
  ["parents", "Parents"],
  ["teachers", "Teachers"],
  ["staff_hr", "Staff attendance and leave"],
  ["payroll", "Payroll"],
  ["classes", "Classes"],
  ["attendance", "Attendance"],
  ["fees", "Fees and payments"],
  ["exam_results", "Exam results"],
  ["assignments", "Assignments"],
  ["users", "Users"],
  ["admissions_enquiries", "Admissions enquiries"],
  ["admissions_applications", "Admissions applications"],
  ["admissions_followups", "Admissions follow-ups"],
  ["certificates", "Certificates"],
  ["id_cards", "ID cards"],
];
const ACTIONS = ["create", "read", "update", "delete", "login", "logout", "failed_login", "export", "restore", "publish", "role_change", "password_reset", "impersonation"];
const MODULES = ["students", "teachers", "staff", "staff_attendance", "leave", "payroll", "roles", "fees", "attendance", "exams", "academic_year", "school_settings", "branches", "assignments", "communication", "events", "admissions", "certificates", "id_cards", "support_tickets", "my_subscription", "audit_log", "backup_export", "users"];
const readData = (response) => response?.data?.data || [];
const errorMessage = (error, fallback) => error?.response?.data?.message || fallback;
const downloadBlob = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
};
const selectOptions = (items) => items.map((item) => ({
  value: item._id,
  label: item.name || item.title || item.className || item.yearName || String(item._id),
}));

export default function DataManagementPage({ initialTab = "audit" }) {
  const user = useSelector((state) => state.auth.user);
  const [tab, setTab] = useState(initialTab);
  const [auditRows, setAuditRows] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [branches, setBranches] = useState([]);
  const [years, setYears] = useState([]);
  const [classes, setClasses] = useState([]);
  const [retention, setRetention] = useState(12);
  const [backupSchedule, setBackupSchedule] = useState({ schedule: "disabled", dayOfWeek: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [auditDetail, setAuditDetail] = useState(null);
  const [filters, setFilters] = useState({ from: "", to: "", userId: "", module: "", action: "", entity: "", search: "" });
  const [appliedFilters, setAppliedFilters] = useState({});
  const [exportDialog, setExportDialog] = useState(false);
  const [exportForm, setExportForm] = useState({ dataset: "students", format: "csv", branchId: "", academicYearId: "", classId: "" });
  const [restoreDialog, setRestoreDialog] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [restorePreview, setRestorePreview] = useState(null);
  const [restoreForm, setRestoreForm] = useState({ mode: "merge", confirmation: "" });
  const [confirmBackup, setConfirmBackup] = useState(null);
  const [saving, setSaving] = useState(false);

  const queryFilters = useMemo(() => Object.fromEntries(
    Object.entries(appliedFilters).filter(([, value]) => value),
  ), [appliedFilters]);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [auditResponse, retentionResponse] = await Promise.all([
        API.get("/data-management/audit", { params: queryFilters }),
        API.get("/data-management/audit/retention"),
      ]);
      setAuditRows(readData(auditResponse));
      setRetention(Number(retentionResponse.data.data?.retentionMonths) || 12);
    } catch (requestError) {
      setError(errorMessage(requestError, "Unable to load audit history."));
    } finally {
      setLoading(false);
    }
  }, [queryFilters]);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await API.get("/data-management/jobs");
      setJobs(readData(response));
    } catch (requestError) {
      setError(errorMessage(requestError, "Unable to load export and backup jobs."));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBackupSchedule = useCallback(async () => {
    try {
      const response = await API.get("/data-management/backups/settings");
      setBackupSchedule({
        schedule: response.data.data?.schedule || "disabled",
        dayOfWeek: Number(response.data.data?.dayOfWeek) || 0,
      });
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to load backup schedule."));
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (tab === "audit") loadAudit();
      else {
        loadJobs();
        if (tab === "backups") loadBackupSchedule();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadAudit, loadBackupSchedule, loadJobs, tab]);

  useEffect(() => {
    let active = true;
    if (tab === "audit") return () => { active = false; };
    Promise.all([
      API.get("/data-management/branches"),
      API.get("/academic-years").catch(() => ({ data: { data: [] } })),
      API.get("/classes").catch(() => ({ data: { data: [] } })),
    ]).then(([branchResponse, yearResponse, classResponse]) => {
      if (!active) return;
      setBranches(readData(branchResponse));
      setYears(readData(yearResponse));
      setClasses(readData(classResponse));
    }).catch((requestError) => notify.error(errorMessage(requestError, "Unable to load export filters.")));
    return () => { active = false; };
  }, [tab]);

  const exportAudit = async () => {
    try {
      const response = await API.get("/data-management/audit/export.csv", {
        params: queryFilters,
        responseType: "blob",
      });
      downloadBlob(response.data, "audit-log.csv");
      notify.success("Audit log exported.");
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to export audit log."));
    }
  };

  const submitExport = async () => {
    setSaving(true);
    try {
      await API.post("/data-management/exports", {
        ...exportForm,
        branchId: exportForm.branchId || undefined,
        academicYearId: exportForm.academicYearId || undefined,
        classId: exportForm.classId || undefined,
      });
      setExportDialog(false);
      setExportForm({ dataset: "students", format: "csv", branchId: "", academicYearId: "", classId: "" });
      notify.success("Export queued. Refresh this page to see its status.");
      await loadJobs();
      return true;
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to queue the export."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const createBackup = async () => {
    setSaving(true);
    try {
      await API.post("/data-management/backups", {});
      notify.success("Backup queued.");
      await loadJobs();
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to create backup."));
    } finally {
      setSaving(false);
    }
  };

  const downloadJob = async (job) => {
    try {
      const response = await API.get(`/data-management/jobs/${job._id}/download`, { responseType: "blob" });
      downloadBlob(response.data, job.fileName || `${job.dataset || "school-backup"}.${job.format || "zip"}`);
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to download this private file."));
    }
  };

  const saveRetention = async () => {
    try {
      await API.patch("/data-management/audit/retention", { retentionMonths: Number(retention) });
      notify.success("Audit retention updated.");
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to save the retention setting."));
    }
  };

  const saveBackupSchedule = async () => {
    try {
      await API.patch("/data-management/backups/settings", backupSchedule);
      notify.success("Automatic backup schedule saved.");
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to save the backup schedule."));
    }
  };

  const openRestore = async (job) => {
    setSaving(true);
    try {
      const response = await API.post(`/data-management/backups/${job._id}/preview`, { mode: "merge" });
      setRestoreTarget(job);
      setRestorePreview(response.data.data);
      setRestoreForm({ mode: "merge", confirmation: "" });
      setRestoreDialog(true);
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to preview this backup."));
    } finally {
      setSaving(false);
    }
  };

  const submitRestore = async () => {
    setSaving(true);
    try {
      await API.post(`/data-management/backups/${restoreTarget._id}/restore`, restoreForm);
      setRestoreDialog(false);
      notify.success("Restore queued. Check job status before using the restored records.");
      await loadJobs();
      return true;
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to queue the restore."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const deleteBackup = async () => {
    if (!confirmBackup) return;
    try {
      await API.delete(`/data-management/backups/${confirmBackup._id}`);
      setConfirmBackup(null);
      notify.success("Backup deleted.");
      await loadJobs();
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to delete the backup."));
    }
  };

  const auditColumns = [
    { field: "createdAt", header: "When", body: (row) => row.createdAt ? new Date(row.createdAt).toLocaleString() : "—" },
    { field: "actorName", header: "User" },
    { field: "actorRole", header: "Role" },
    { field: "module", header: "Module" },
    { field: "action", header: "Action", body: (row) => <StatusBadge>{row.action}</StatusBadge> },
    { field: "entityType", header: "Entity" },
    { field: "summary", header: "Summary" },
  ];
  const jobColumns = [
    { field: "createdAt", header: "Created", body: (row) => new Date(row.createdAt).toLocaleString() },
    { field: "kind", header: "Type", body: (row) => row.kind === "export" ? `${row.dataset} (${row.format})` : row.kind },
    { field: "status", header: "Status", body: (row) => (
      <div className="space-y-1">
        <StatusBadge>{row.status}</StatusBadge>
        {row.error && <p className="max-w-xs text-xs text-danger">{row.error}</p>}
      </div>
    ) },
    { field: "fileSize", header: "Size", body: (row) => row.fileSize ? `${(row.fileSize / 1024 / 1024).toFixed(2)} MB` : "—" },
    { field: "checksum", header: "SHA-256", body: (row) => row.checksum ? <code className="text-xs">{row.checksum.slice(0, 12)}…</code> : "—" },
    { field: "expiresAt", header: "Expires", body: (row) => row.expiresAt ? new Date(row.expiresAt).toLocaleString() : "—" },
    { field: "fileName", header: "File", body: (row) => (
      <div className="flex flex-wrap gap-2">
        {row.status === "ready" && row.filePath !== "" && (
          <SecondaryButton onClick={() => downloadJob(row)} icon={<FiDownload aria-hidden="true" />}>Download</SecondaryButton>
        )}
        {row.kind === "backup" && row.status === "ready" && user?.roleName === "Org Admin" && (
          <>
            <SecondaryButton onClick={() => openRestore(row)}>Preview / Restore</SecondaryButton>
            <SecondaryButton onClick={() => setConfirmBackup(row)}>Delete</SecondaryButton>
          </>
        )}
      </div>
    ) },
  ];

  return (
    <main className="space-y-6 p-4 sm:p-6">
      <PageHeader
        title={tab === "audit" ? "Audit Log" : "Data Export & Backup"}
        description="Review administrative activity, export tenant data, and manage private backups."
        breadcrumbs={["Administration", tab === "audit" ? "Audit Log" : "Data Export & Backup"]}
        actions={<SecondaryButton onClick={tab === "audit" ? loadAudit : loadJobs} icon={<FiRefreshCw aria-hidden="true" />}>Refresh</SecondaryButton>}
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "audit", label: "Audit Log" },
          { value: "exports", label: "Data Export" },
          { value: "backups", label: "Backup & Restore" },
        ]}
      />

      {tab === "audit" && (
        <section className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Entries shown" value={auditRows.length} icon={<FiShield />} />
            <StatCard label="Retention" value={`${retention} months`} detail="Automatic cleanup follows this setting" icon={<FiArchive />} />
          </div>
          <div className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input type="date" label="From" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} />
              <Input type="date" label="To" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} />
              <Select label="Module" value={filters.module} onChange={(event) => setFilters({ ...filters, module: event.target.value })}>
                <option value="">All modules</option>
                {MODULES.map((module) => <option key={module} value={module}>{module.replace(/_/g, " ")}</option>)}
              </Select>
              <Select label="Action" value={filters.action} onChange={(event) => setFilters({ ...filters, action: event.target.value })}>
                <option value="">All actions</option>
                {ACTIONS.map((action) => <option key={action} value={action}>{action.replace(/_/g, " ")}</option>)}
              </Select>
              <Input label="User ID" value={filters.userId} onChange={(event) => setFilters({ ...filters, userId: event.target.value })} placeholder="Filter by user ID" />
              <Input label="Entity" value={filters.entity} onChange={(event) => setFilters({ ...filters, entity: event.target.value })} placeholder="Entity type" />
              <Input label="Search" value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} placeholder="Summary, user or entity" />
              <div className="flex items-end gap-2">
                <SecondaryButton onClick={() => setAppliedFilters(filters)}>Apply filters</SecondaryButton>
                <SecondaryButton onClick={() => {
                  const empty = { from: "", to: "", userId: "", module: "", action: "", entity: "", search: "" };
                  setFilters(empty);
                  setAppliedFilters(empty);
                }}>Clear</SecondaryButton>
              </div>
            </div>
          </div>
          <PremiumDataTable
            title="Activity history"
            subtitle="Entries are append-only and scoped to your organization or branch."
            data={auditRows}
            columns={auditColumns}
            loading={loading}
            error={error}
            onRetry={loadAudit}
            hideExport
            toolbarActions={<SecondaryButton onClick={exportAudit} icon={<FiDownload aria-hidden="true" />}>Export filtered CSV</SecondaryButton>}
            rowActions={{ view: setAuditDetail, getLabel: (row) => row.entityType || "audit entry" }}
            emptyTitle="No audit entries"
            emptyMessage="Activity appears here as school records are created or changed."
          />
          <div className="flex flex-wrap items-end gap-3 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4">
            <Input type="number" min="1" max="120" label="Retention period (months)" value={retention} onChange={(event) => setRetention(event.target.value)} />
            <PrimaryButton onClick={saveRetention}>Save retention</PrimaryButton>
          </div>
        </section>
      )}

      {tab === "exports" && (
        <PremiumDataTable
          title="Export jobs"
          subtitle="Private downloads expire after 24 hours. Sensitive credentials are excluded."
          data={jobs.filter((job) => job.kind === "export")}
          columns={jobColumns}
          loading={loading}
          error={error}
          onRetry={loadJobs}
          hideExport
          onAdd={() => setExportDialog(true)}
          addLabel="New export"
          emptyTitle="No exports yet"
          emptyMessage="Choose a dataset to queue your first export."
        />
      )}

      {tab === "backups" && (
        <section className="space-y-4">
          <div className="grid gap-3 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Select label="Automatic backup" value={backupSchedule.schedule} onChange={(event) => setBackupSchedule({ ...backupSchedule, schedule: event.target.value })}>
              <option value="disabled">Disabled</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </Select>
            {backupSchedule.schedule === "weekly" ? (
              <Select label="Day of week" value={backupSchedule.dayOfWeek} onChange={(event) => setBackupSchedule({ ...backupSchedule, dayOfWeek: Number(event.target.value) })}>
                {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day, index) => <option key={day} value={index}>{day}</option>)}
              </Select>
            ) : <p className="text-sm text-muted">Automatic backups run through the background worker.</p>}
            <PrimaryButton onClick={saveBackupSchedule}>Save schedule</PrimaryButton>
          </div>
          <PremiumDataTable
            title="Private backups and restore jobs"
            subtitle="Archives are stored outside the public web root. Verify the checksum before downloading."
            data={jobs.filter((job) => job.kind !== "export")}
            columns={jobColumns}
            loading={loading}
            error={error}
            onRetry={loadJobs}
            hideExport
            toolbarActions={<PrimaryButton onClick={createBackup} loading={saving}>Create backup now</PrimaryButton>}
            emptyTitle="No backups yet"
            emptyMessage="Create a private backup of this organization’s data."
          />
        </section>
      )}

      <FormDialog
        visible={exportDialog}
        onHide={() => setExportDialog(false)}
        title="Create data export"
        subtitle="Exports run as background jobs and are available privately for 24 hours."
        onSubmit={submitExport}
        saving={saving}
        submitLabel="Queue export"
      >
        <Select label="Dataset" value={exportForm.dataset} onChange={(event) => setExportForm({
          ...exportForm,
          dataset: event.target.value,
          ...(event.target.value === "users" ? { academicYearId: "", classId: "" } : {}),
        })}>
          {DATASETS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        <Select label="Format" value={exportForm.format} onChange={(event) => setExportForm({ ...exportForm, format: event.target.value })}>
          <option value="csv">CSV</option>
          <option value="xlsx">Excel (.xlsx)</option>
        </Select>
        <Select label="Branch" value={exportForm.branchId} onChange={(event) => setExportForm({ ...exportForm, branchId: event.target.value })}>
          <option value="">All accessible branches</option>
          {selectOptions(branches).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </Select>
        {exportForm.dataset !== "users" && (
          <>
            <Select label="Academic year" value={exportForm.academicYearId} onChange={(event) => setExportForm({ ...exportForm, academicYearId: event.target.value })}>
              <option value="">All years</option>
              {selectOptions(years).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
            <Select label="Class" value={exportForm.classId} onChange={(event) => setExportForm({ ...exportForm, classId: event.target.value })}>
              <option value="">All classes</option>
              {selectOptions(classes).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </>
        )}
        <p className="text-sm text-muted">Exports are limited to 100,000 rows and 50 MB. Passwords and tokens are never included.</p>
      </FormDialog>

      <FormDialog
        visible={restoreDialog}
        onHide={() => setRestoreDialog(false)}
        title="Preview and restore backup"
        subtitle="Restore only a backup belonging to this organization."
        onSubmit={submitRestore}
        saving={saving}
        submitLabel="Queue restore"
        submitDisabled={restoreForm.confirmation !== restorePreview?.manifest?.organizationName}
        size="lg"
      >
        <Select label="Restore mode" value={restoreForm.mode} onChange={(event) => setRestoreForm({ ...restoreForm, mode: event.target.value })}>
          <option value="merge">Merge missing records only</option>
          <option value="replace">Replace existing data (creates safety backup first)</option>
        </Select>
        <Input label="Type organization name to confirm" value={restoreForm.confirmation} onChange={(event) => setRestoreForm({ ...restoreForm, confirmation: event.target.value })} required />
        <div className="md:col-span-2 rounded-card border border-[var(--color-border)] bg-[var(--color-app-bg)] p-4">
          <h3 className="mb-2 font-semibold">Backup preview</h3>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(restorePreview?.counts || {}, null, 2)}</pre>
        </div>
      </FormDialog>

      <FormDialog
        visible={Boolean(auditDetail)}
        onHide={() => setAuditDetail(null)}
        title={auditDetail?.summary || "Audit entry"}
        subtitle={auditDetail?.createdAt ? new Date(auditDetail.createdAt).toLocaleString() : ""}
        onSubmit={() => true}
        submitLabel="Close"
        footer={({ close }) => <div className="flex justify-end"><SecondaryButton onClick={close}>Close</SecondaryButton></div>}
      >
        <div className="md:col-span-2 space-y-4">
          <p><strong>User:</strong> {auditDetail?.actorName} ({auditDetail?.actorRole})</p>
          <p><strong>Action:</strong> {auditDetail?.action} · {auditDetail?.module} · {auditDetail?.entityType} {auditDetail?.entityId}</p>
          <div className="grid gap-4 md:grid-cols-2">
            <div><h3 className="mb-2 font-semibold">Before</h3><pre className="max-h-72 overflow-auto rounded-card bg-[var(--color-app-bg)] p-3 text-xs">{JSON.stringify(auditDetail?.before, null, 2) || "—"}</pre></div>
            <div><h3 className="mb-2 font-semibold">After</h3><pre className="max-h-72 overflow-auto rounded-card bg-[var(--color-app-bg)] p-3 text-xs">{JSON.stringify(auditDetail?.after, null, 2) || "—"}</pre></div>
          </div>
        </div>
      </FormDialog>

      <ConfirmPopup
        visible={Boolean(confirmBackup)}
        onHide={() => setConfirmBackup(null)}
        header="Delete backup"
        message="This permanently deletes the selected private backup file."
        acceptLabel="Delete backup"
        accept={deleteBackup}
      />
    </main>
  );
}
