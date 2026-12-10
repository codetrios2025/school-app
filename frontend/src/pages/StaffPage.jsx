import { useCallback, useEffect, useMemo, useState } from "react";
import { FiBriefcase, FiUsers } from "react-icons/fi";
import { Link } from "react-router-dom";
import API from "../services/api";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import FormDialog from "../components/UI/FormDialog";
import Input from "../components/UI/Input";
import { PhoneInput } from "../components/UI/ValidatedInputs";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import PrimaryButton from "../components/UI/PrimaryButton";
import Select from "../components/UI/Select";
import StatCard from "../components/UI/StatCard";
import { DateCell, PersonCell, StatusBadge } from "../components/UI/tableTemplates";
import { notify } from "../utils/toast.jsx";
import { formatStaffRecordStatus } from "../utils/staffHr";

const emptyForm = {
  name: "",
  email: "",
  phone: "",
  employeeId: "",
  designation: "",
  department: "",
  joiningDate: "",
  leavingDate: "",
  createLogin: false,
};

export default function StaffPage() {
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [photo, setPhoto] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [employmentConflict, setEmploymentConflict] = useState(null);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await API.get("/staff");
      setStaff(response.data.data || []);
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to load staff";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(loadStaff, 0);
    return () => window.clearTimeout(timer);
  }, [loadStaff]);

  const openNew = () => {
    setEmploymentConflict(null);
    setEditing(null);
    setForm(emptyForm);
    setPhoto(null);
    setDialogOpen(true);
  };
  const openEdit = (record) => {
    setEmploymentConflict(null);
    setEditing(record);
    setForm({
      name: record.name || "",
      email: record.email || "",
      phone: record.phone || "",
      employeeId: record.employeeId || "",
      designation: record.designation || "",
      department: record.department || "",
      joiningDate: record.joiningDate ? String(record.joiningDate).slice(0, 10) : "",
      leavingDate: record.leavingDate ? String(record.leavingDate).slice(0, 10) : "",
      createLogin: false,
    });
    setPhoto(null);
    setDialogOpen(true);
  };

  const saveStaff = async () => {
    setSaving(true);
    const data = new FormData();
    data.append("teacherData", JSON.stringify(form));
    if (photo) data.append("photo", photo);
    try {
      const response = editing
        ? await API.put(`/staff/${editing._id}`, data)
        : await API.post("/staff", data);
      if (response.data.credentialsSent === false && response.data.loginEnabled) {
        notify.error(response.data.message || "Staff profile created but login email could not be sent");
      } else {
        notify.success(editing ? "Staff profile updated" : "Staff profile created");
      }
      setDialogOpen(false);
      setEmploymentConflict(null);
      await loadStaff();
      return true;
    } catch (requestError) {
      if (requestError.response?.data?.code === "EMPLOYMENT_DATE_CONFLICT") {
        setEmploymentConflict(requestError.response.data);
      }
      notify.error(requestError.response?.data?.message || "Unable to save staff profile");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const deactivateStaff = async () => {
    if (!deactivateTarget) return;
    try {
      await API.patch(`/staff/${deactivateTarget._id}/deactivate`);
      notify.success(`${deactivateTarget.name} was deactivated`);
      setDeactivateTarget(null);
      await loadStaff();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to deactivate staff");
    }
  };

  const activeCount = useMemo(() => staff.filter((item) => item.status === "active").length, [staff]);
  const columns = [
    { field: "name", header: "Employee", body: (row) => <PersonCell name={row.name} subtext={row.email} />, className: "min-w-56" },
    { field: "employeeId", header: "Employee ID", className: "min-w-32" },
    { field: "designation", header: "Designation", body: (row) => <PersonCell name={row.designation || "—"} subtext={row.department} className="gap-1" />, className: "min-w-48" },
    { field: "phone", header: "Phone", className: "min-w-32" },
    { field: "joiningDate", header: "Joining date", body: (row) => <DateCell value={row.joiningDate} />, className: "min-w-36" },
    { field: "status", header: "Status", body: (row) => <StatusBadge status={formatStaffRecordStatus(row)} />, className: "min-w-28" },
    { field: "loginEnabled", header: "Portal login", body: (row) => row.loginEnabled ? "Enabled" : "Not enabled", className: "min-w-28" },
  ];

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Staff"
        subtitle="Manage non-teaching employees and optional portal access."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Staff"]}
        actions={<PrimaryButton onClick={openNew} icon={<FiBriefcase aria-hidden="true" />}>Add staff</PrimaryButton>}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Total staff" value={staff.length} loading={loading} icon={<FiUsers />} />
        <StatCard label="Active staff" value={activeCount} loading={loading} icon={<FiBriefcase />} />
      </div>
      <PremiumDataTable
        columns={columns}
        data={staff}
        loading={loading}
        error={error}
        onRetry={loadStaff}
        title="Staff directory"
        subtitle="Employee records are scoped to this branch."
        searchPlaceholder="Search name, email, employee ID, designation..."
        permissionModule="staff"
        hideExport
        onAdd={openNew}
        addLabel="Add staff"
        rowActions={{
          edit: openEdit,
          getLabel: (row) => row.name,
          moreActions: (row) => row.status === "active"
            ? [{ label: "Deactivate", onSelect: () => setDeactivateTarget(row) }]
            : [],
        }}
        emptyTitle="No staff records"
        emptyMessage="Add a non-teaching employee to start managing staff attendance and leave."
      />
      <FormDialog
        visible={dialogOpen}
        onHide={() => setDialogOpen(false)}
        title={editing ? "Edit staff profile" : "Add staff"}
        subtitle="Add the employee details used by the staff attendance and leave modules."
        onSubmit={saveStaff}
        saving={saving}
        submitLabel={editing ? "Save changes" : "Create staff profile"}
      >
        <Input label="Name *" required maxLength={100} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
        <Input label="Employee ID *" required maxLength={30} value={form.employeeId} onChange={(event) => setForm((current) => ({ ...current, employeeId: event.target.value.toUpperCase() }))} />
        <Input label="Email *" required type="email" maxLength={254} value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} />
        <PhoneInput label="Phone" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} />
        <Input label="Designation *" required maxLength={80} value={form.designation} onChange={(event) => setForm((current) => ({ ...current, designation: event.target.value }))} placeholder="e.g. Accountant, Driver, Librarian" />
        <Input label="Department" maxLength={80} value={form.department} onChange={(event) => setForm((current) => ({ ...current, department: event.target.value }))} />
        <Input label="Joining date *" required type="date" value={form.joiningDate} onChange={(event) => setForm((current) => ({ ...current, joiningDate: event.target.value }))} />
        {editing && (
          <Input
            label="Last working day (leave blank if still working)"
            type="date"
            min={form.joiningDate}
            hint="After this date attendance, leave and salary stop."
            value={form.leavingDate}
            onChange={(event) => setForm((current) => ({ ...current, leavingDate: event.target.value }))}
          />
        )}
        {employmentConflict && (
          <div role="alert" className="rounded-card border border-warning/30 bg-warning/10 p-3 text-sm text-[var(--color-text)] md:col-span-2">
            {employmentConflict.message}{" "}
            <Link className="font-semibold underline" to={employmentConflict.action.path}>Review conflicting records</Link>
          </div>
        )}
        <label className="premium-field block">
          <span className="premium-field-label mb-1.5 block">Photo</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhoto(event.target.files?.[0] || null)} className="premium-form-control w-full rounded-[var(--radius-control)] border px-3 py-2 text-sm" />
          <span className="premium-field-hint mt-1.5 block">JPG, PNG, or WebP; maximum 2 MB.</span>
        </label>
        {!editing && (
          <Select label="Portal login" value={String(form.createLogin)} onChange={(event) => setForm((current) => ({ ...current, createLogin: event.target.value === "true" }))}>
            <option value="false">No login account</option>
            <option value="true">Create employee login</option>
          </Select>
        )}
      </FormDialog>
      <ConfirmPopup
        visible={Boolean(deactivateTarget)}
        onHide={() => setDeactivateTarget(null)}
        header={`Deactivate ${deactivateTarget?.name || "staff member"}?`}
        message="The employee will no longer be included in daily attendance or be able to sign in."
        acceptLabel="Deactivate"
        accept={deactivateStaff}
      />
    </section>
  );
}
