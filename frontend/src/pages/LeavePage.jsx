import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FiCalendar, FiCheck, FiClock, FiDownload, FiSettings, FiUsers, FiX } from "react-icons/fi";
import { usePermission } from "../features/auth/permissions";
import API from "../services/api";
import DetailDrawer from "../components/UI/DetailDrawer";
import FormDialog from "../components/UI/FormDialog";
import Input from "../components/UI/Input";
import LeaveBalanceDrawer from "../components/LeaveBalanceDrawer";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import Select from "../components/UI/Select";
import StatCard from "../components/UI/StatCard";
import StatusBadge from "../components/UI/StatusBadge";
import { DateCell } from "../components/UI/tableTemplates";
import { notify } from "../utils/toast.jsx";

const blankType = {
  name: "",
  daysPerYear: 0,
  paid: true,
  carryForwardLimit: 0,
  halfDayAllowed: true,
  documentRequiredAfterDays: 0,
  applicableTo: ["teacher", "staff"],
  accrual: "yearly",
  active: true,
};
const employeeKey = (row) => `${row.employeeType}:${row._id}`;

export default function LeavePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const canEdit = usePermission("leave", "edit");
  const canExport = usePermission("leave", "export");
  const [requests, setRequests] = useState([]);
  const [balances, setBalances] = useState([]);
  const [types, setTypes] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [summary, setSummary] = useState({ pending: 0, approvedThisMonth: 0 });
  const [settings, setSettings] = useState({ yearBasis: "calendar", firstApprover: "hr_manager", prorateNewJoiners: true });
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState(null);
  const [periods, setPeriods] = useState([]);
  const [periodsError, setPeriodsError] = useState("");
  const [typeOpen, setTypeOpen] = useState(false);
  const [editingType, setEditingType] = useState(null);
  const [typeForm, setTypeForm] = useState(blankType);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState(settings);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [balanceOpen, setBalanceOpen] = useState(false);
  const [balanceForm, setBalanceForm] = useState({ employeeType: "teacher", employeeId: "", leaveTypeId: "", year: new Date().getFullYear(), adjustment: "", reason: "" });
  const [presetBalanceEmployee, setPresetBalanceEmployee] = useState(null);
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [leaveTypeFilter, setLeaveTypeFilter] = useState("");
  const [balanceSearch, setBalanceSearch] = useState("");
  const [historyYear, setHistoryYear] = useState(String(new Date().getFullYear()));
  const [detailHistory, setDetailHistory] = useState({ key: "", requests: [] });
  const [onBehalfOpen, setOnBehalfOpen] = useState(false);
  const [onBehalfEmployee, setOnBehalfEmployee] = useState(null);
  const [onBehalfFile, setOnBehalfFile] = useState(null);
  const [onBehalfForm, setOnBehalfForm] = useState({ leaveTypeId: "", fromDate: "", toDate: "", reason: "", halfDay: false, halfDaySession: "first" });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [requestResponse, balanceResponse, typeResponse, employeeResponse, settingsResponse] = await Promise.all([
        API.get("/staff-hr/leave/requests", { params: statusFilter ? { status: statusFilter } : {} }),
        API.get("/staff-hr/leave/balances"),
        API.get("/staff-hr/leave/types"),
        API.get("/staff-hr/employees"),
        API.get("/staff-hr/leave/settings"),
      ]);
      setRequests(requestResponse.data.data || []);
      setBalances(balanceResponse.data.data || []);
      setSummary(requestResponse.data.summary || { pending: 0, approvedThisMonth: 0 });
      setTypes(typeResponse.data.data || []);
      setEmployees(employeeResponse.data.data || []);
      setSettings(settingsResponse.data.data || { yearBasis: "calendar", firstApprover: "hr_manager", prorateNewJoiners: true });
      setSettingsForm(settingsResponse.data.data || { yearBasis: "calendar", firstApprover: "hr_manager", prorateNewJoiners: true });
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to load leave management";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    const timer = window.setTimeout(loadData, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  const decide = async (request, decision, remarks = "") => {
    setSaving(true);
    try {
      await API.post(`/staff-hr/leave/requests/${request._id}/decision`, { decision, remarks });
      notify.success(decision === "approve" ? "Leave request approved" : "Leave request rejected");
      setSelected(null);
      setRejectOpen(false);
      setRejectReason("");
      await loadData();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || `Unable to ${decision} leave request`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openType = (type = null) => {
    setEditingType(type);
    setTypeForm(type ? {
      name: type.name,
      daysPerYear: type.daysPerYear,
      paid: type.paid,
      carryForwardLimit: type.carryForwardLimit,
      halfDayAllowed: type.halfDayAllowed,
      documentRequiredAfterDays: type.documentRequiredAfterDays,
      applicableTo: type.applicableTo || ["teacher", "staff"],
      accrual: type.accrual || "yearly",
      active: type.active,
    } : blankType);
    setTypeOpen(true);
  };
  const saveType = async () => {
    setSaving(true);
    try {
      await API.request({
        method: editingType ? "put" : "post",
        url: editingType ? `/staff-hr/leave/types/${editingType._id}` : "/staff-hr/leave/types",
        data: typeForm,
      });
      notify.success(editingType ? "Leave type updated" : "Leave type created");
      setTypeOpen(false);
      await loadData();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to save leave type");
      return false;
    } finally {
      setSaving(false);
    }
  };
  const saveSettings = async () => {
    setSaving(true);
    try {
      const response = await API.put("/staff-hr/leave/settings", settingsForm);
      setSettings(response.data.data);
      setSettingsOpen(false);
      notify.success("Leave settings updated");
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to save leave settings");
      return false;
    } finally {
      setSaving(false);
    }
  };
  const adjustBalance = async () => {
    setSaving(true);
    try {
      await API.patch("/staff-hr/leave/balances", { ...balanceForm, adjustment: Number(balanceForm.adjustment) });
      notify.success("Leave balance adjusted");
      setBalanceOpen(false);
      setPresetBalanceEmployee(null);
      setBalanceForm((current) => ({ ...current, adjustment: "", reason: "" }));
      await loadData();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to adjust leave balance");
      return false;
    } finally {
      setSaving(false);
    }
  };
  const openBalanceFor = (employee, leaveTypeId = "") => {
    const applicableTypes = types.filter((type) => type.applicableTo.includes(employee.employeeType));
    setPresetBalanceEmployee(employee);
    setBalanceForm({
      employeeType: employee.employeeType,
      employeeId: employee._id,
      leaveTypeId: leaveTypeId || applicableTypes[0]?._id || "",
      year: balances[0]?.year || new Date().getFullYear(),
      adjustment: "",
      reason: "",
    });
    setBalanceOpen(true);
  };
  const openOnBehalfForm = (employee) => {
    setOnBehalfEmployee(employee);
    const leaveType = types.find((type) => type.active && type.applicableTo.includes(employee.employeeType));
    setOnBehalfFile(null);
    setOnBehalfForm({
      leaveTypeId: leaveType?._id || "",
      fromDate: "",
      toDate: "",
      reason: "",
      halfDay: false,
      halfDaySession: "first",
    });
    setOnBehalfOpen(true);
  };
  const submitOnBehalf = async () => {
    if (!onBehalfEmployee) return false;
    setSaving(true);
    try {
      const formData = new FormData();
      Object.entries({
        ...onBehalfForm,
        employeeType: onBehalfEmployee.employeeType,
        employeeId: onBehalfEmployee._id,
      }).forEach(([key, value]) => formData.append(key, String(value)));
      if (onBehalfFile) formData.append("attachment", onBehalfFile);
      await API.post("/staff-hr/leave/requests/on-behalf", formData);
      notify.success("Leave request submitted on behalf of the employee");
      setOnBehalfOpen(false);
      setOnBehalfEmployee(null);
      await loadData();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to submit leave request");
      return false;
    } finally {
      setSaving(false);
    }
  };
  const loadPeriods = async (request) => {
    setPeriods([]);
    setPeriodsError("");
    try {
      const response = await API.get(`/staff-hr/leave/requests/${request._id}/periods`);
      setPeriods(response.data.data || []);
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to load affected timetable periods";
      setPeriodsError(message);
      notify.error(message);
    }
  };
  const downloadAttachment = async (request) => {
    try {
      const response = await API.get(`/staff-hr/leave/requests/${request._id}/attachment`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = request.attachmentName || "leave-attachment";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to download attachment");
    }
  };

  const employeeMap = useMemo(() => new Map(employees.map((employee) => [employeeKey(employee), employee])), [employees]);
  const registerTypes = useMemo(() => types.filter((type) => type.active), [types]);
  const employeeRows = useMemo(() => employees.map((employee) => {
    const employeeBalances = balances.filter((balance) =>
      balance.employeeType === employee.employeeType && String(balance.employeeId) === String(employee._id));
    const balancesByType = Object.fromEntries(employeeBalances.map((balance) => [String(balance.leaveTypeId), balance]));
    const lowBalance = employeeBalances.some((balance) => {
      const entitlement = Number(balance.opening || 0) + Number(balance.accrued || 0) + Number(balance.adjusted || 0);
      return entitlement > 0 && Number(balance.balance || 0) / entitlement <= 0.2;
    });
    const designation = employee.designation || (employee.employeeType === "teacher" ? "Teacher" : "Staff");
    return {
      ...employee,
      employeeName: employee.name,
      employeeCode: employee.employeeId,
      employeeRole: `${employee.employeeType === "teacher" ? "Teacher" : "Staff"} · ${designation}`,
      balancesByType,
      totalBalance: employeeBalances.reduce((total, balance) => total + Number(balance.balance || 0), 0),
      totalUsed: employeeBalances.reduce((total, balance) => total + Number(balance.used || 0), 0),
      lowBalance,
    };
  }), [employees, balances]);
  const selectedEmployeeId = searchParams.get("employee") || "";
  const selectedEmployee = employeeRows.find((employee) => String(employee._id) === selectedEmployeeId) || null;
  const detailHistoryKey = `${selectedEmployee?.employeeType || ""}:${selectedEmployeeId}:${historyYear}`;
  const detailRequests = detailHistory.key === detailHistoryKey ? detailHistory.requests : [];
  const historyLoading = Boolean(selectedEmployee && /^\d{4}$/.test(historyYear) && detailHistory.key !== detailHistoryKey);
  const visibleEmployeeRows = useMemo(() => employeeRows.filter((employee) => {
    if (departmentFilter && employee.department !== departmentFilter) return false;
    if (roleFilter && employee.employeeRole !== roleFilter) return false;
    if (leaveTypeFilter && !employee.balancesByType[leaveTypeFilter]) return false;
    if (balanceSearch && !employee.name.toLocaleLowerCase().includes(balanceSearch.trim().toLocaleLowerCase())) return false;
    return true;
  }), [balanceSearch, departmentFilter, employeeRows, leaveTypeFilter, roleFilter]);
  const departments = useMemo(() => [...new Set(employees.map((employee) => employee.department).filter(Boolean))].sort(), [employees]);
  const roles = useMemo(() => [...new Set(employeeRows.map((employee) => employee.employeeRole))].sort(), [employeeRows]);

  const openEmployee = (employee) => {
    const next = new URLSearchParams(searchParams);
    next.set("employee", employee._id);
    setSearchParams(next);
    setHistoryYear(String(balances[0]?.year || new Date().getFullYear()));
  };
  const balanceRowActions = {
    view: openEmployee,
    getLabel: (employee) => `${employee.name} leave balance`,
  };
  const closeEmployee = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("employee");
    setSearchParams(next);
  };

  useEffect(() => {
    if (!selectedEmployee || !/^\d{4}$/.test(historyYear)) {
      return undefined;
    }
    let active = true;
    API.get("/staff-hr/leave/requests", {
      params: {
        employeeType: selectedEmployee.employeeType,
        employeeId: selectedEmployee._id,
        year: historyYear,
      },
    }).then((response) => {
      if (active) setDetailHistory({ key: detailHistoryKey, requests: response.data.data || [] });
    }).catch((requestError) => {
      if (!active) return;
      setDetailHistory({ key: detailHistoryKey, requests: [] });
      notify.error(requestError.response?.data?.message || "Unable to load leave history");
    });
    return () => { active = false; };
  }, [detailHistoryKey, historyYear, selectedEmployee]);

  useEffect(() => {
    if (!loading && selectedEmployeeId && !selectedEmployee) {
      const next = new URLSearchParams(searchParams);
      next.delete("employee");
      setSearchParams(next, { replace: true });
    }
  }, [loading, searchParams, selectedEmployee, selectedEmployeeId, setSearchParams]);

  const downloadBalanceCsv = () => {
    const quote = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const headers = [
      "Employee",
      "Employee ID",
      "Role",
      "Department",
      "Total balance",
      "Total used",
      "Status",
    ];
    const rows = visibleEmployeeRows.map((employee) => [
      employee.name,
      employee.employeeId,
      employee.employeeRole,
      employee.department,
      employee.totalBalance,
      employee.totalUsed,
      employee.lowBalance ? "Low balance" : "OK",
    ]);
    const csv = [headers, ...rows].map((row) => row.map(quote).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `leave-balance-register-${balances[0]?.year || new Date().getFullYear()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const columns = [
    { field: "employeeId.name", header: "Employee", body: (row) => {
      const employee = employeeMap.get(`${row.employeeType}:${row.employeeId}`);
      return <div><p className="font-medium text-[var(--color-text)]">{employee?.name || "Employee"}</p><p className="text-xs text-muted">{employee?.employeeId || row.employeeType}</p></div>;
    }, className: "min-w-52" },
    { field: "leaveTypeId.name", header: "Leave type", body: (row) => row.leaveTypeId?.name || "Leave", className: "min-w-32" },
    { field: "fromDate", header: "From", body: (row) => <DateCell value={row.fromDate} />, className: "min-w-28" },
    { field: "toDate", header: "To", body: (row) => <DateCell value={row.toDate} />, className: "min-w-28" },
    { field: "days", header: "Days", body: (row) => row.days, className: "min-w-20" },
    { field: "status", header: "Status", body: (row) => <StatusBadge>{row.status}</StatusBadge>, className: "min-w-28" },
    { field: "createdAt", header: "Applied", body: (row) => <DateCell value={row.createdAt} />, className: "min-w-28" },
  ];

  const rowActions = {
    view: (request) => { setSelected(request); loadPeriods(request); },
    getLabel: (request) => `${employeeMap.get(`${request.employeeType}:${request.employeeId}`)?.name || "Employee"} leave request`,
    moreActions: (request) => [
      ...(request.status === "pending" ? [
        { label: "Approve", onSelect: () => decide(request, "approve") },
        { label: "Reject", onSelect: () => { setSelected(request); setRejectReason(""); setRejectOpen(true); } },
      ] : []),
      ...(request.employeeType === "teacher" ? [{ label: "Arrange substitute", onSelect: () => { setSelected(request); loadPeriods(request); } }] : []),
    ],
  };

  const selectedLeaveEmployee = selected && employeeMap.get(`${selected.employeeType}:${selected.employeeId}`);
  const substitutionUrl = selected?.employeeType === "teacher"
    ? `/timetable?tab=substitutions&teacherId=${selected.employeeId}&date=${selected.fromDate}`
    : "";
  const employeeOptions = employees.filter((item) => item.employeeType === balanceForm.employeeType);
  const previewBalance = balances.find((item) =>
    item.employeeType === balanceForm.employeeType &&
    String(item.employeeId) === String(balanceForm.employeeId) &&
    String(item.leaveTypeId?._id || item.leaveTypeId) === String(balanceForm.leaveTypeId));
  const currentPreviewBalance = Number(previewBalance?.balance || 0);
  const adjustedPreviewBalance = currentPreviewBalance + (Number(balanceForm.adjustment) || 0);
  const readOnlyEmployeeLabel = (employee) =>
    `${employee?.name || "Employee"} · ${employee?.employeeCode || employee?.employeeId || "ID not set"}`;

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Leave Management"
        subtitle="Review requests, configure leave rules, and manage employee balances."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Leave"]}
        actions={(
          <>
            <SecondaryButton onClick={() => { setSettingsForm(settings); setSettingsOpen(true); }} icon={<FiSettings aria-hidden="true" />}>Leave settings</SecondaryButton>
            <SecondaryButton onClick={() => { setPresetBalanceEmployee(null); setBalanceForm({ employeeType: "teacher", employeeId: "", leaveTypeId: types[0]?._id || "", year: new Date().getFullYear(), adjustment: "", reason: "" }); setBalanceOpen(true); }}>Adjust balance</SecondaryButton>
            <PrimaryButton onClick={() => openType()} icon={<FiCalendar aria-hidden="true" />}>Add leave type</PrimaryButton>
          </>
        )}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Pending requests" value={summary.pending} loading={loading} icon={<FiClock />} />
        <StatCard label="Approved this month" value={summary.approvedThisMonth} loading={loading} icon={<FiCheck />} />
        <StatCard label="Employees" value={employees.length} loading={loading} icon={<FiUsers />} />
      </div>
      <div className="flex flex-wrap gap-3">
        {types.map((type) => (
          <button key={type._id} type="button" onClick={() => openType(type)} className="min-w-48 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-left shadow-card transition hover:border-[var(--color-accent)]">
            <span className="flex items-center justify-between gap-3"><strong>{type.name}</strong><StatusBadge>{type.active ? "active" : "inactive"}</StatusBadge></span>
            <span className="mt-2 block text-sm text-muted">{type.daysPerYear} days/year · {type.paid ? "Paid" : "Unpaid"} · {type.accrual}</span>
          </button>
        ))}
      </div>
      <PremiumDataTable
        columns={[
          {
            field: "employeeName",
            header: "Employee",
            body: (row) => (
              <div>
                <p className="font-medium text-[var(--color-text)]">{row.employeeName}</p>
                <p className="text-xs text-muted">{row.employeeCode || "Employee ID not set"}</p>
                <p className="mt-1 text-xs text-muted">{row.employeeRole}</p>
              </div>
            ),
            className: "min-w-56",
          },
          { field: "totalBalance", header: "Total balance", body: (row) => <span className="font-medium tabular-nums">{row.totalBalance} days left</span>, className: "min-w-36" },
          { field: "totalUsed", header: "Total used", body: (row) => <span className="tabular-nums">{row.totalUsed}</span>, className: "min-w-24" },
          {
            field: "lowBalance",
            header: "Status",
            body: (row) => row.lowBalance
              ? <StatusBadge tone="warning">Low balance</StatusBadge>
              : <StatusBadge tone="success">OK</StatusBadge>,
            className: "min-w-32",
          },
        ]}
        data={visibleEmployeeRows}
        loading={loading}
        error={error}
        onRetry={loadData}
        title="Leave balance register"
        subtitle="One row per active employee with their total remaining balance and usage."
        searchPlaceholder="Search employee name..."
        globalFilterFields={["employeeName", "employeeCode", "employeeRole", "department"]}
        searchValue={balanceSearch}
        onSearchChange={setBalanceSearch}
        onRowClick={openEmployee}
        rowActions={balanceRowActions}
        permissionModule="leave"
        hideExport
        filters={(
          <>
            <Select aria-label="Filter balances by department" value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}>
              <option value="">All departments</option>
              {departments.map((department) => <option key={department} value={department}>{department}</option>)}
            </Select>
            <Select aria-label="Filter balances by role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
              <option value="">All roles</option>
              {roles.map((role) => <option key={role} value={role}>{role}</option>)}
            </Select>
            <Select aria-label="Filter balances by leave type" value={leaveTypeFilter} onChange={(event) => setLeaveTypeFilter(event.target.value)}>
              <option value="">All leave types</option>
              {registerTypes.map((type) => <option key={type._id} value={type._id}>{type.name}</option>)}
            </Select>
          </>
        )}
        toolbarActions={canExport && <SecondaryButton onClick={downloadBalanceCsv} icon={<FiDownload aria-hidden="true" />}>Export CSV</SecondaryButton>}
        emptyTitle="No employees match"
        emptyMessage={employees.length ? "Adjust the department, role, or leave type filters." : "Add employees to create leave balances."}
      />
      <PremiumDataTable
        columns={columns}
        data={requests}
        loading={loading}
        error={error}
        onRetry={loadData}
        title="Leave requests"
        subtitle="Approval writes On leave attendance for working days only."
        searchPlaceholder="Search leave requests..."
        permissionModule="leave"
        hideExport
        filters={<Select aria-label="Filter leave requests by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option></Select>}
        rowActions={rowActions}
        emptyTitle="No leave requests"
        emptyMessage="New employee requests will appear here."
      />

      <DetailDrawer
        visible={Boolean(selected) && !rejectOpen}
        onHide={() => setSelected(null)}
        title={selectedLeaveEmployee?.name || "Leave request"}
        status={selected?.status}
        ariaLabel="leave request details"
        actions={selected?.status === "pending" ? (
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={() => { setRejectOpen(true); setRejectReason(""); }} icon={<FiX aria-hidden="true" />}>Reject</SecondaryButton>
            <PrimaryButton onClick={() => decide(selected, "approve")} loading={saving} icon={<FiCheck aria-hidden="true" />}>Approve</PrimaryButton>
          </div>
        ) : null}
      >
        {selected && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <div><p className="text-xs text-muted">Leave type</p><p className="mt-1 font-medium">{selected.leaveTypeId?.name}</p></div>
              <div><p className="text-xs text-muted">Requested days</p><p className="mt-1 font-medium">{selected.days}</p></div>
              <div><p className="text-xs text-muted">From</p><p className="mt-1 font-medium">{selected.fromDate}</p></div>
              <div><p className="text-xs text-muted">To</p><p className="mt-1 font-medium">{selected.toDate}</p></div>
            </div>
            <section><h3 className="font-semibold">Reason</h3><p className="mt-1 whitespace-pre-wrap text-sm text-muted">{selected.reason}</p></section>
            {selected.attachment && <SecondaryButton onClick={() => downloadAttachment(selected)}>Download attachment</SecondaryButton>}
            {selected.remarks && <section><h3 className="font-semibold">Decision remarks</h3><p className="mt-1 text-sm text-muted">{selected.remarks}</p></section>}
            {selected.employeeType === "teacher" && (
              <section className="space-y-3">
                <h3 className="font-semibold">Affected timetable periods</h3>
                {periodsError && <p role="alert" className="text-sm text-danger">{periodsError}</p>}
                {periods.length
                  ? <ul className="space-y-2">{periods.map((period) => <li key={period._id} className="rounded-card border border-[var(--color-border)] p-3 text-sm">{period.day} · Period {period.periodOrder} · {period.subjectId?.name || "Class"} · {period.classId?.className || "Class"} {period.classId?.section || ""}</li>)}</ul>
                  : !periodsError && <p className="text-sm text-muted">Loading periods or no timetable periods match these dates.</p>}
                <Link to={substitutionUrl} className="inline-flex items-center gap-2 text-sm font-medium text-primary-700 underline">Arrange substitute</Link>
              </section>
            )}
          </div>
        )}
      </DetailDrawer>

      <LeaveBalanceDrawer
        visible={Boolean(selectedEmployee)}
        onHide={closeEmployee}
        employee={selectedEmployee}
        balances={selectedEmployee
          ? registerTypes.map((type) => selectedEmployee.balancesByType[type._id]).filter(Boolean)
          : []}
        requests={detailRequests}
        year={historyYear}
        onYearChange={setHistoryYear}
        historyLoading={historyLoading}
        actions={selectedEmployee && canEdit && (
          <div className="flex flex-wrap justify-end gap-2">
            <SecondaryButton onClick={() => openBalanceFor(selectedEmployee)}>Adjust leave balance</SecondaryButton>
            <PrimaryButton onClick={() => openOnBehalfForm(selectedEmployee)}>Apply leave on behalf</PrimaryButton>
          </div>
        )}
      />

      <FormDialog visible={typeOpen} onHide={() => setTypeOpen(false)} title={editingType ? `Edit ${editingType.name} leave` : "Add leave type"} subtitle="Set branch-specific balance and eligibility rules." onSubmit={saveType} saving={saving} submitLabel={editingType ? "Save leave type" : "Create leave type"}>
        <Input label="Name *" required maxLength={60} value={typeForm.name} onChange={(event) => setTypeForm((current) => ({ ...current, name: event.target.value }))} />
        <Input label="Days per year" type="number" min="0" max="366" value={typeForm.daysPerYear} onChange={(event) => setTypeForm((current) => ({ ...current, daysPerYear: Number(event.target.value) }))} />
        <Input label="Carry-forward limit" type="number" min="0" max="366" value={typeForm.carryForwardLimit} onChange={(event) => setTypeForm((current) => ({ ...current, carryForwardLimit: Number(event.target.value) }))} />
        <Input label="Document required after (days)" type="number" min="0" max="366" value={typeForm.documentRequiredAfterDays} onChange={(event) => setTypeForm((current) => ({ ...current, documentRequiredAfterDays: Number(event.target.value) }))} />
        <Select label="Accrual" value={typeForm.accrual} onChange={(event) => setTypeForm((current) => ({ ...current, accrual: event.target.value }))}><option value="yearly">Yearly</option><option value="monthly">Monthly</option></Select>
        <Select label="Pay status" value={String(typeForm.paid)} onChange={(event) => setTypeForm((current) => ({ ...current, paid: event.target.value === "true" }))}><option value="true">Paid</option><option value="false">Unpaid</option></Select>
        <Select label="Half-day allowed" value={String(typeForm.halfDayAllowed)} onChange={(event) => setTypeForm((current) => ({ ...current, halfDayAllowed: event.target.value === "true" }))}><option value="true">Allowed</option><option value="false">Not allowed</option></Select>
        <Select label="Applicable to" value={typeForm.applicableTo.join(",")} onChange={(event) => setTypeForm((current) => ({ ...current, applicableTo: event.target.value.split(",") }))}><option value="teacher,staff">Teachers and staff</option><option value="teacher">Teachers</option><option value="staff">Staff</option></Select>
        <Select label="Status" value={String(typeForm.active)} onChange={(event) => setTypeForm((current) => ({ ...current, active: event.target.value === "true" }))}><option value="true">Active</option><option value="false">Inactive</option></Select>
      </FormDialog>

      <FormDialog visible={settingsOpen} onHide={() => setSettingsOpen(false)} title="Leave settings" subtitle="Choose the leave-year basis and first approver." onSubmit={saveSettings} saving={saving} submitLabel="Save settings">
        <Select label="Leave year" value={settingsForm.yearBasis} onChange={(event) => setSettingsForm((current) => ({ ...current, yearBasis: event.target.value }))}><option value="calendar">Calendar year</option><option value="academic">Academic year</option></Select>
        <Select label="First approver" value={settingsForm.firstApprover} onChange={(event) => setSettingsForm((current) => ({ ...current, firstApprover: event.target.value }))}><option value="hr_manager">HR Manager</option><option value="branch_admin">Branch Admin</option></Select>
        <Select label="Prorate leave for new joiners" value={String(settingsForm.prorateNewJoiners !== false)} onChange={(event) => setSettingsForm((current) => ({ ...current, prorateNewJoiners: event.target.value === "true" }))}><option value="true">On</option><option value="false">Off</option></Select>
        <p className="self-center text-sm text-muted">Yearly Casual and Other leave is prorated from the joining month to the end of the leave year, rounded to the nearest half day.</p>
      </FormDialog>

      <FormDialog visible={rejectOpen} onHide={() => { setRejectOpen(false); setSelected(null); }} title="Reject leave request" subtitle="A rejection reason is required and will be sent to the employee." onSubmit={() => decide(selected, "reject", rejectReason)} saving={saving} submitLabel="Reject request">
        <div className="md:col-span-2"><Input label="Reason *" required maxLength={1000} value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} /></div>
      </FormDialog>

      <FormDialog visible={balanceOpen} onHide={() => setBalanceOpen(false)} title="Adjust leave balance" subtitle="Every adjustment requires a reason and is written to the audit log." onSubmit={adjustBalance} saving={saving} submitLabel="Save adjustment">
        {presetBalanceEmployee ? (
          <Input label="Employee" value={readOnlyEmployeeLabel(presetBalanceEmployee)} readOnly />
        ) : (
          <>
            <Select label="Employee category" value={balanceForm.employeeType} onChange={(event) => setBalanceForm((current) => ({ ...current, employeeType: event.target.value, employeeId: "" }))}><option value="teacher">Teacher</option><option value="staff">Staff</option></Select>
            <Select label="Employee *" required value={balanceForm.employeeId} onChange={(event) => setBalanceForm((current) => ({ ...current, employeeId: event.target.value }))}><option value="">Choose employee</option>{employeeOptions.map((item) => <option key={item._id} value={item._id}>{item.name} · {item.employeeId || item.designation}</option>)}</Select>
          </>
        )}
        <Select label="Leave type *" required value={balanceForm.leaveTypeId} onChange={(event) => setBalanceForm((current) => ({ ...current, leaveTypeId: event.target.value }))}><option value="">Choose leave type</option>{types.filter((type) => type.applicableTo.includes(balanceForm.employeeType)).map((type) => <option key={type._id} value={type._id}>{type.name}</option>)}</Select>
        <Input label="Year *" required type="number" min="2000" max="2200" value={balanceForm.year} onChange={(event) => setBalanceForm((current) => ({ ...current, year: Number(event.target.value) }))} />
        <Input label="Adjustment (+/- days) *" required type="number" step="0.5" value={balanceForm.adjustment} onChange={(event) => setBalanceForm((current) => ({ ...current, adjustment: event.target.value }))} />
        <p role="status" className="self-center text-sm text-muted">Balance preview: {currentPreviewBalance} → {adjustedPreviewBalance} days</p>
        <Input label="Reason *" required maxLength={500} value={balanceForm.reason} onChange={(event) => setBalanceForm((current) => ({ ...current, reason: event.target.value }))} />
      </FormDialog>

      <FormDialog visible={onBehalfOpen} onHide={() => setOnBehalfOpen(false)} title={`Apply leave for ${onBehalfEmployee?.name || "employee"}`} subtitle="This creates a pending leave request for the selected employee." onSubmit={submitOnBehalf} saving={saving} submitLabel="Submit leave request">
        <Input label="Employee" value={readOnlyEmployeeLabel(onBehalfEmployee)} readOnly />
        <Select label="Leave type *" required value={onBehalfForm.leaveTypeId} onChange={(event) => setOnBehalfForm((current) => ({ ...current, leaveTypeId: event.target.value }))}>
          <option value="">Choose leave type</option>
          {types.filter((type) => type.active && type.applicableTo.includes(onBehalfEmployee?.employeeType)).map((type) => <option key={type._id} value={type._id}>{type.name}</option>)}
        </Select>
        <Input label="From *" required type="date" min={String(onBehalfEmployee?.joiningDate || "").slice(0, 10)} max={String(onBehalfEmployee?.leavingDate || "").slice(0, 10) || undefined} value={onBehalfForm.fromDate} onChange={(event) => setOnBehalfForm((current) => ({ ...current, fromDate: event.target.value, toDate: current.toDate < event.target.value ? event.target.value : current.toDate }))} />
        <Input label="To *" required type="date" min={onBehalfForm.fromDate || String(onBehalfEmployee?.joiningDate || "").slice(0, 10)} max={String(onBehalfEmployee?.leavingDate || "").slice(0, 10) || undefined} value={onBehalfForm.toDate} onChange={(event) => setOnBehalfForm((current) => ({ ...current, toDate: event.target.value }))} />
        <Select label="Half day" value={String(onBehalfForm.halfDay)} onChange={(event) => setOnBehalfForm((current) => ({ ...current, halfDay: event.target.value === "true" }))}><option value="false">No</option><option value="true">Yes</option></Select>
        {onBehalfForm.halfDay && <Select label="Half-day session" value={onBehalfForm.halfDaySession} onChange={(event) => setOnBehalfForm((current) => ({ ...current, halfDaySession: event.target.value }))}><option value="first">First half</option><option value="second">Second half</option></Select>}
        <div className="md:col-span-2"><Input label="Reason *" required maxLength={1000} value={onBehalfForm.reason} onChange={(event) => setOnBehalfForm((current) => ({ ...current, reason: event.target.value }))} /></div>
        <label className="premium-field block md:col-span-2">
          <span className="premium-field-label mb-1.5 block">Supporting document</span>
          <input type="file" accept=".pdf,image/jpeg,image/png" onChange={(event) => setOnBehalfFile(event.target.files?.[0] || null)} className="premium-form-control w-full rounded-[var(--radius-control)] border px-3 py-2 text-sm" />
        </label>
      </FormDialog>
    </section>
  );
}
