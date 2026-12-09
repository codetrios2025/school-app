import { useCallback, useEffect, useMemo, useState } from "react";
import { FiCalendar, FiCheck, FiDownload, FiSettings, FiUpload } from "react-icons/fi";
import API from "../services/api";
import FormDialog from "../components/UI/FormDialog";
import Input from "../components/UI/Input";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import Select from "../components/UI/Select";
import StatCard from "../components/UI/StatCard";
import StatusBadge from "../components/UI/StatusBadge";
import { formatStaffHrStatus } from "../utils/staffHr";
import { notify } from "../utils/toast.jsx";

const todayKey = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const employeeKey = (row) => `${row.employeeType}:${row._id}`;
const statusOptions = [
  ["present", "Present"],
  ["absent", "Absent"],
  ["half_day", "Half day"],
  ["late", "Late"],
];
const emptySettings = {
  shiftStartTime: "09:00",
  shiftEndTime: "17:00",
  graceMinutes: 10,
  halfDayHours: 4,
  selfCheckInEnabled: false,
  timezone: "Asia/Kolkata",
};

export default function StaffAttendancePage() {
  const [date, setDate] = useState(todayKey);
  const [data, setData] = useState([]);
  const [changes, setChanges] = useState({});
  const [settings, setSettings] = useState(emptySettings);
  const [settingsForm, setSettingsForm] = useState(emptySettings);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dayOff, setDayOff] = useState(null);
  const [locked, setLocked] = useState(false);
  const [editReason, setEditReason] = useState("");
  const [registerMode, setRegisterMode] = useState(false);
  const [register, setRegister] = useState(null);
  const [saving, setSaving] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lockOpen, setLockOpen] = useState(false);
  const [lockReason, setLockReason] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState(null);
  const [importing, setImporting] = useState(false);

  const loadDay = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [attendance, shiftSettings] = await Promise.all([
        API.get("/staff-hr/today", { params: { date } }),
        API.get("/staff-hr/settings"),
      ]);
      setData(attendance.data.data || []);
      setDayOff(attendance.data.dayOff || null);
      setLocked(Boolean(attendance.data.locked));
      setChanges({});
      setSettings(shiftSettings.data.data || emptySettings);
      setSettingsForm(shiftSettings.data.data || emptySettings);
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to load staff attendance";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    const timer = window.setTimeout(loadDay, 0);
    return () => window.clearTimeout(timer);
  }, [loadDay]);

  const loadRegister = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await API.get("/staff-hr/register", { params: { month: date.slice(0, 7) } });
      setRegister(response.data);
      setRegisterMode(true);
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to load monthly register";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [date]);

  const attendanceCounts = useMemo(() => ({
    present: data.filter((item) => ["present", "late", "half_day"].includes(item.status)).length,
    absent: data.filter((item) => item.status === "absent").length,
    onLeave: data.filter((item) => item.status === "on_leave").length,
    notMarked: data.filter((item) => item.status === "not_marked").length,
  }), [data]);

  const displayedData = useMemo(() => data.map((row) => ({
    ...row,
    status: changes[employeeKey(row)]?.status ?? row.status,
  })), [data, changes]);

  const setStatus = (row, status) => setChanges((current) => ({
    ...current,
    [employeeKey(row)]: { employeeType: row.employeeType, employeeId: row._id, status },
  }));
  const markAllPresent = () => setChanges(Object.fromEntries(
    data.filter((row) => !dayOff && row.editable)
      .map((row) => [employeeKey(row), { employeeType: row.employeeType, employeeId: row._id, status: "present" }]),
  ));

  const saveAttendance = async () => {
    const entries = Object.values(changes);
    if (!entries.length) {
      notify.error("Change at least one attendance status before saving");
      return false;
    }
    setSaving(true);
    try {
      await API.post("/staff-hr/mark", { date, entries, reason: editReason });
      notify.success("Staff attendance saved");
      setEditReason("");
      await loadDay();
      if (registerMode) await loadRegister();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to save staff attendance");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveSettings = async () => {
    setSaving(true);
    try {
      const response = await API.put("/staff-hr/settings", settingsForm);
      setSettings(response.data.data);
      setSettingsOpen(false);
      notify.success("Staff attendance settings updated");
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to update settings");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const lockMonth = async () => {
    setSaving(true);
    try {
      await API.post("/staff-hr/lock", { month: date.slice(0, 7), reason: lockReason });
      setLockOpen(false);
      setLockReason("");
      notify.success(`Attendance locked for ${date.slice(0, 7)}`);
      await loadDay();
      if (registerMode) await loadRegister();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to lock attendance month");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const downloadCsv = async () => {
    try {
      const response = await API.get("/staff-hr/export", {
        params: { month: date.slice(0, 7) },
        responseType: "blob",
      });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `staff-attendance-${date.slice(0, 7)}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to export attendance");
    }
  };

  const readCsv = async (file) => {
    if (!file) return;
    try {
      setCsv(await file.text());
      setPreview(null);
    } catch {
      notify.error("Unable to read the selected CSV file");
    }
  };
  const previewCsv = async () => {
    setImporting(true);
    try {
      const response = await API.post("/staff-hr/import/preview", { date, csv });
      setPreview(response.data);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to preview CSV");
    } finally {
      setImporting(false);
    }
  };
  const applyImport = async () => {
    if (!preview?.data?.length) return;
    setImporting(true);
    try {
      const entries = preview.data.filter((row) => !row.error).map((row) => ({
        employeeType: row.employee.employeeType,
        employeeId: row.employee._id,
        status: row.status,
      }));
      if (!entries.length) {
        notify.error("There are no valid rows to import");
        return;
      }
      await API.post("/staff-hr/mark", { date, entries });
      notify.success(`Imported attendance for ${entries.length} employees`);
      setImportOpen(false);
      setPreview(null);
      await loadDay();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to import attendance");
      return false;
    } finally {
      setImporting(false);
    }
  };

  const dayColumns = [
    { field: "name", header: "Employee", body: (row) => <div><p className="font-medium text-[var(--color-text)]">{row.name}</p><p className="text-xs text-muted">{row.employeeId || row.designation} · {row.employeeType}</p></div>, className: "min-w-52" },
    { field: "department", header: "Department", body: (row) => row.department || "—", className: "min-w-36" },
    { field: "status", header: "Attendance", body: (row) => {
      if (!row.editable || dayOff || row.status === "on_leave") return <StatusBadge>{formatStaffHrStatus(row.status)}</StatusBadge>;
      const value = row.status === "not_marked" ? "" : row.status;
      return (
        <select
          aria-label={`Attendance status for ${row.name}`}
          value={value}
          onChange={(event) => setStatus(row, event.target.value)}
          className="premium-form-control h-10 min-w-32 rounded-[var(--radius-control)] border px-3 text-sm"
        >
          <option value="">Not marked</option>
          {statusOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      );
    }, className: "min-w-40" },
    { field: "attendance.checkIn", header: "Check in", body: (row) => row.attendance?.checkIn ? new Date(row.attendance.checkIn).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—", className: "min-w-28" },
    { field: "attendance.checkOut", header: "Check out", body: (row) => row.attendance?.checkOut ? new Date(row.attendance.checkOut).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—", className: "min-w-28" },
  ];

  const registerColumns = [
    { field: "name", header: "Employee", body: (row) => <div><p className="font-medium">{row.name}</p><p className="text-xs text-muted">{row.employeeId || row.designation}</p></div>, className: "min-w-48" },
    ...(register?.days || []).map((day) => ({
      field: day,
      header: day.slice(-2),
      body: (row) => {
        const status = row.days.find((item) => item.date === day)?.status || "not_marked";
        return <span className="inline-flex min-w-8 justify-center"><StatusBadge>{formatStaffHrStatus(status)}</StatusBadge></span>;
      },
      className: "min-w-20",
    })),
    { field: "summary.present", header: "Present", body: (row) => row.summary.present, className: "min-w-20" },
    { field: "summary.absent", header: "Absent", body: (row) => row.summary.absent, className: "min-w-20" },
    { field: "summary.late", header: "Late", body: (row) => row.summary.late, className: "min-w-20" },
    { field: "summary.on_leave", header: "Leave", body: (row) => row.summary.on_leave, className: "min-w-20" },
  ];

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Staff Attendance"
        subtitle="Record daily attendance, review monthly registers, and configure shift rules."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Staff Attendance"]}
        actions={(
          <>
            <SecondaryButton onClick={() => { setSettingsForm(settings); setSettingsOpen(true); }} icon={<FiSettings aria-hidden="true" />}>Shift settings</SecondaryButton>
            <SecondaryButton onClick={downloadCsv} icon={<FiDownload aria-hidden="true" />}>Export CSV</SecondaryButton>
          </>
        )}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Present / late / half day" value={attendanceCounts.present} loading={loading} icon={<FiCheck />} />
        <StatCard label="Absent" value={attendanceCounts.absent} loading={loading} icon={<FiCalendar />} />
        <StatCard label="On leave" value={attendanceCounts.onLeave} loading={loading} icon={<FiCalendar />} />
        <StatCard label="Not marked" value={attendanceCounts.notMarked} loading={loading} icon={<FiCalendar />} />
      </div>
      <PremiumDataTable
        columns={registerMode ? registerColumns : dayColumns}
        data={registerMode ? register?.data || [] : displayedData}
        loading={loading}
        error={error}
        onRetry={registerMode ? loadRegister : loadDay}
        title={registerMode ? `Monthly register · ${date.slice(0, 7)}` : "Daily register"}
        subtitle={registerMode ? "Holidays and weekly offs are calculated from the shared Events & Holidays calendar." : "Attendance is recorded in the active branch and academic year."}
        searchPlaceholder="Search employee name, ID, or department..."
        hideExport
        filters={<Input aria-label="Attendance date" type="date" value={date} onChange={(event) => { setDate(event.target.value); setRegisterMode(false); }} />}
        toolbarActions={(
          <>
            <SecondaryButton onClick={() => setImportOpen(true)} icon={<FiUpload aria-hidden="true" />}>Import CSV</SecondaryButton>
            <SecondaryButton onClick={() => { setRegisterMode(!registerMode); if (!registerMode) loadRegister(); }}>
              {registerMode ? "Daily view" : "Monthly register"}
            </SecondaryButton>
            <SecondaryButton onClick={() => { setLockReason(""); setLockOpen(true); }} disabled={locked}>
              {locked ? "Month locked" : "Lock month"}
            </SecondaryButton>
            {!registerMode && (
              <>
                <SecondaryButton onClick={markAllPresent} disabled={Boolean(dayOff) || locked}>Mark all present</SecondaryButton>
                <PrimaryButton onClick={saveAttendance} loading={saving} disabled={Boolean(dayOff) || (locked && !editReason.trim())}>Save attendance</PrimaryButton>
              </>
            )}
          </>
        )}
        emptyTitle={dayOff ? (dayOff.isHoliday ? "Holiday" : "Weekly off") : "No employees found"}
        emptyMessage={dayOff ? `${dayOff.title} is automatically protected from attendance edits.` : "Add teachers or staff members to see the branch attendance list."}
      />
      {locked && (
        <div className="rounded-card border border-warning/30 bg-warning/10 p-4 text-sm text-[var(--color-text)]">
          This month is locked. To make an audited correction, enter a reason below.
          <Input label="Correction reason" required value={editReason} onChange={(event) => setEditReason(event.target.value)} maxLength={500} className="mt-3" />
        </div>
      )}
      {dayOff && <p role="status" className="text-sm text-muted">{dayOff.title}: daily attendance is generated from the school calendar and cannot be changed.</p>}

      <FormDialog visible={settingsOpen} onHide={() => setSettingsOpen(false)} title="Staff attendance settings" subtitle="Configure the branch shift and employee check-in options." onSubmit={saveSettings} saving={saving} submitLabel="Save settings">
        <Input label="Shift starts" required type="time" value={settingsForm.shiftStartTime} onChange={(event) => setSettingsForm((current) => ({ ...current, shiftStartTime: event.target.value }))} />
        <Input label="Shift ends" required type="time" value={settingsForm.shiftEndTime} onChange={(event) => setSettingsForm((current) => ({ ...current, shiftEndTime: event.target.value }))} />
        <Input label="Grace minutes" required type="number" min="0" max="240" value={settingsForm.graceMinutes} onChange={(event) => setSettingsForm((current) => ({ ...current, graceMinutes: Number(event.target.value) }))} />
        <Input label="Half-day threshold (hours)" required type="number" min="1" max="12" value={settingsForm.halfDayHours} onChange={(event) => setSettingsForm((current) => ({ ...current, halfDayHours: Number(event.target.value) }))} />
        <Input label="Timezone" required maxLength={80} value={settingsForm.timezone} onChange={(event) => setSettingsForm((current) => ({ ...current, timezone: event.target.value }))} />
        <Select label="Employee self check-in" value={String(settingsForm.selfCheckInEnabled)} onChange={(event) => setSettingsForm((current) => ({ ...current, selfCheckInEnabled: event.target.value === "true" }))}>
          <option value="false">Disabled</option><option value="true">Enabled</option>
        </Select>
      </FormDialog>

      <FormDialog visible={lockOpen} onHide={() => setLockOpen(false)} title={`Lock ${date.slice(0, 7)} attendance`} subtitle="HR can still correct a locked month by entering a reason; the change is audit logged." onSubmit={lockMonth} saving={saving} submitLabel="Lock month">
        <div className="md:col-span-2"><Input label="Lock note (optional)" maxLength={500} value={lockReason} onChange={(event) => setLockReason(event.target.value)} /></div>
      </FormDialog>

      <FormDialog visible={importOpen} onHide={() => { setImportOpen(false); setPreview(null); }} title="Import staff attendance" subtitle="CSV requires EmployeeID and Status columns. Preview the rows before applying them." onSubmit={previewCsv} saving={importing} submitLabel="Preview CSV">
        <label className="premium-field block md:col-span-2">
          <span className="premium-field-label mb-1.5 block">CSV file</span>
          <input type="file" accept=".csv,text/csv" onChange={(event) => readCsv(event.target.files?.[0])} className="premium-form-control w-full rounded-[var(--radius-control)] border px-3 py-2 text-sm" />
        </label>
        <label className="premium-field block md:col-span-2">
          <span className="premium-field-label mb-1.5 block">CSV contents</span>
          <textarea value={csv} onChange={(event) => setCsv(event.target.value)} rows={6} placeholder={"EmployeeID,Status\nEMP-1001,Present"} className="premium-form-control w-full rounded-[var(--radius-control)] border p-3 text-sm" />
        </label>
        {preview && <div className="md:col-span-2 rounded-card border border-[var(--color-border)] p-3 text-sm">{preview.validCount} valid rows · {preview.data.length - preview.validCount} rows need attention
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">{preview.data.map((row) => <li key={row.rowNumber} className={row.error ? "text-danger" : "text-muted"}>Row {row.rowNumber}: {row.employee?.name || row.employeeId} · {row.error || row.status}</li>)}</ul>
          <SecondaryButton className="mt-3" onClick={applyImport} loading={importing}>Apply valid rows</SecondaryButton>
        </div>}
      </FormDialog>
    </section>
  );
}
