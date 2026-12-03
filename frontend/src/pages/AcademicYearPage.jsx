import { useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { FiCalendar, FiCheckCircle, FiClock, FiLayers } from "react-icons/fi";
import API from "../services/api";
import PageHeader from "../components/UI/PageHeader";
import StatCard from "../components/UI/StatCard";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import FormDialog from "../components/UI/FormDialog";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import Input from "../components/UI/Input";
import Select from "../components/UI/Select";
import StatusBadge from "../components/UI/StatusBadge";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import { DateCell } from "../components/UI/tableTemplates";
import { refreshAcademicYears, selectAcademicYear, setAcademicYears } from "../features/academicYear/academicYearSlice";
import { usePermission } from "../features/auth/permissions";
import { notify } from "../utils/toast.jsx";

const emptyForm = () => ({ name: "", startDate: "", endDate: "", status: "upcoming" });
const dateInputValue = (value) => value ? new Date(value).toISOString().slice(0, 10) : "";

export default function AcademicYearPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { years, selectedYearId, refreshVersion } = useSelector((state) => state.academicYear);
  const canCreate = usePermission("academic_year", "create");
  const canEdit = usePermission("academic_year", "edit");
  const canPromote = usePermission("academic_year", "create");
  const today = new Date();
  const selectedYear = years.find((year) => year._id === selectedYearId) ||
    years.find((year) => year.isCurrent) ||
    years.find((year) => new Date(year.startDate) <= today && new Date(year.endDate) >= today);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingYear, setEditingYear] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [confirmCloseYear, setConfirmCloseYear] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const readOnly = selectedYear?.status === "closed";
  const activeCount = useMemo(() => years.filter((year) => year.status === "active").length, [years]);
  const upcomingCount = useMemo(() => years.filter((year) => year.status === "upcoming").length, [years]);
  const closedCount = useMemo(() => years.filter((year) => year.status === "closed").length, [years]);

  useEffect(() => {
    let active = true;
    API.get("/academic-years")
      .then((response) => {
        if (active) {
          dispatch(setAcademicYears(response.data.data || []));
          setError("");
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || "Unable to load academic years");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [dispatch, refresh, refreshVersion]);

  const openCreate = () => {
    setEditingYear(null);
    setForm(emptyForm());
    setDialogOpen(true);
  };
  const openEdit = (year) => {
    setEditingYear(year);
    setForm({
      name: year.name,
      startDate: dateInputValue(year.startDate),
      endDate: dateInputValue(year.endDate),
      status: year.status,
    });
    setDialogOpen(true);
  };
  const closeDialog = () => {
    setDialogOpen(false);
    setEditingYear(null);
    setForm(emptyForm());
  };
  const saveYear = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await notify.promise(
        editingYear
          ? API.put(`/academic-years/${editingYear._id}`, form)
          : API.post("/academic-years", form),
        {
          loading: editingYear ? "Saving academic year..." : "Creating academic year...",
          success: editingYear ? "Academic year updated" : "Academic year created",
          error: (requestError) => requestError.response?.data?.message || "Unable to save academic year",
        },
      );
      closeDialog();
      setLoading(true);
      setRefresh((value) => value + 1);
      dispatch(refreshAcademicYears());
      return true;
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  };
  const setCurrent = async (year) => {
    try {
      await notify.promise(API.patch(`/academic-years/${year._id}/current`), {
        loading: "Changing current academic year...",
        success: `${year.name} is now the current year`,
        error: (requestError) => requestError.response?.data?.message || "Unable to set current year",
      });
      dispatch(selectAcademicYear(year._id));
      setLoading(true);
      setRefresh((value) => value + 1);
      dispatch(refreshAcademicYears());
    } catch {
      return;
    }
  };
  const closeYear = async () => {
    if (!confirmCloseYear) return;
    try {
      await notify.promise(API.patch(`/academic-years/${confirmCloseYear._id}/close`), {
        loading: "Closing academic year...",
        success: `${confirmCloseYear.name} is now read-only`,
        error: (requestError) => requestError.response?.data?.message || "Unable to close academic year",
      });
      setConfirmCloseYear(null);
      setLoading(true);
      setRefresh((value) => value + 1);
      dispatch(refreshAcademicYears());
    } catch {
      return;
    }
  };
  const deleteYear = async (year) => {
    try {
      await notify.promise(API.delete(`/academic-years/${year._id}`), {
        loading: "Deleting academic year...",
        success: "Academic year deleted",
        error: (requestError) => requestError.response?.data?.message || "Unable to delete academic year",
      });
      setLoading(true);
      setRefresh((value) => value + 1);
      dispatch(refreshAcademicYears());
    } catch {
      return;
    }
  };

  const columns = [
    { field: "name", header: "Academic year", sortable: true, style: { minWidth: "12rem" } },
    { field: "startDate", header: "Start date", body: (year) => <DateCell value={year.startDate} />, style: { minWidth: "11rem" } },
    { field: "endDate", header: "End date", body: (year) => <DateCell value={year.endDate} />, style: { minWidth: "11rem" } },
    {
      field: "status",
      header: "Status",
      body: (year) => (
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={year.status === "active" ? "success" : year.status === "upcoming" ? "info" : "neutral"}>
            {year.isCurrent ? "Current" : year.status}
          </StatusBadge>
          {year.status === "closed" && <span className="text-muted-copy text-muted">Read only</span>}
        </div>
      ),
      style: { minWidth: "12rem" },
    },
  ];

  const actionsEnabled = canEdit && !readOnly;
  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Academic Years"
        subtitle="Manage school-year dates, current-year selection, and read-only archives."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Academic Years"]}
        actions={
          <div className="flex flex-wrap gap-2">
            {selectedYear?.status === "closed" && <StatusBadge tone="neutral">Read only</StatusBadge>}
            {canCreate && !readOnly && <PrimaryButton onClick={openCreate}>Add academic year</PrimaryButton>}
            {canPromote && <SecondaryButton onClick={() => navigate("/promotions")}>Student promotion</SecondaryButton>}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total academic years" value={years.length} icon={<FiLayers />} loading={loading} />
        <StatCard label="Active years" value={activeCount} icon={<FiCheckCircle />} loading={loading} />
        <StatCard label="Upcoming years" value={upcomingCount} icon={<FiCalendar />} loading={loading} />
        <StatCard label="Closed years" value={closedCount} icon={<FiClock />} loading={loading} />
      </div>
      {!loading && !selectedYear && (
        <section className="flex flex-col gap-3 rounded-card border border-warning/40 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between" role="status">
          <div>
            <h2 className="font-semibold text-[var(--color-text)]">No current academic year is available</h2>
            <p className="mt-1 text-sm text-muted">Create a year covering today, then mark it current. Academic years are shared across your organization’s branches.</p>
          </div>
          {canCreate && <PrimaryButton onClick={openCreate}>Create academic year</PrimaryButton>}
        </section>
      )}

      <PremiumDataTable
        permissionModule="academic_year"
        columns={columns}
        data={years}
        loading={loading}
        error={error}
        onRetry={() => { setLoading(true); setRefresh((value) => value + 1); }}
        title="Academic year directory"
        subtitle={selectedYear ? `Selected: ${selectedYear.name}${readOnly ? " · Read only" : ""}` : "No current academic year selected"}
        searchPlaceholder="Search academic years"
        globalFilterFields={["name", "status"]}
        rowActions={{
          edit: openEdit,
          delete: deleteYear,
          canEdit: (year) => actionsEnabled && year.status !== "closed",
          canDelete: (year) => actionsEnabled && year.status !== "active" && !year.isCurrent,
          getLabel: (year) => year.name,
          moreActions: (year) => [
            ...(year.isCurrent ? [] : [{
              label: "Set as current",
              disabled: !canEdit || year.status === "closed",
              onSelect: setCurrent,
            }]),
            ...(year.status === "closed" ? [] : [{
              label: "Close year",
              disabled: !canEdit || year.isCurrent,
              onSelect: setConfirmCloseYear,
            }]),
          ],
        }}
        emptyTitle="No academic years"
        emptyMessage="Create an academic year to start organizing school records by year."
      />

      <FormDialog
        key={`${dialogOpen}-${editingYear?._id || "new"}`}
        visible={dialogOpen}
        onHide={closeDialog}
        title={editingYear ? "Edit academic year" : "Add academic year"}
        subtitle="Set the label and date range used to organize school records."
        size="md"
        onSubmit={saveYear}
        saving={saving}
        submitLabel={editingYear ? "Save changes" : "Create year"}
      >
        <Input label="Year name *" required maxLength={20} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. 2027-28" />
        <Select label="Status *" required value={form.status} disabled={Boolean(editingYear?.isCurrent)} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
          <option value="upcoming">Upcoming</option>
          <option value="active">Active</option>
        </Select>
        <Input label="Start date *" required type="date" value={form.startDate} onChange={(event) => setForm((current) => ({ ...current, startDate: event.target.value }))} />
        <Input label="End date *" required type="date" min={form.startDate || undefined} value={form.endDate} onChange={(event) => setForm((current) => ({ ...current, endDate: event.target.value }))} />
      </FormDialog>

      <ConfirmPopup
        visible={Boolean(confirmCloseYear)}
        onHide={() => setConfirmCloseYear(null)}
        header={`Close ${confirmCloseYear?.name || "academic year"}?`}
        message="Closing this year makes its records read-only. You can no longer edit attendance, fees, or assignments in this year."
        acceptLabel="Close year"
        accept={closeYear}
      />
    </section>
  );
}
