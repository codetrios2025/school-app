import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { useSearchParams } from "react-router-dom";
import {
  FiDownload,
  FiEye,
  FiPlus,
  FiRefreshCw,
  FiSettings,
  FiX,
} from "react-icons/fi";
import API from "../services/api";
import {
  DetailDrawer,
  FormDialog,
  IconButton,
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
import { formatPaise, formatPercentBps, parsePaise, parseRateBps } from "../utils/payrollMoney";
import { formatPayrollStatus } from "../utils/payrollStatus";

const TABS = [
  { value: "runs", label: "Runs" },
  { value: "salary", label: "Salary Structure" },
  { value: "advances", label: "Advances" },
  { value: "payslips", label: "Payslips" },
  { value: "reports", label: "Reports" },
  { value: "settings", label: "Settings" },
];
const MONTH = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
};
const readData = (response) => response?.data?.data || [];
const errorMessage = (error, fallback) => error?.response?.data?.message || fallback;
const employeeName = (employee) => `${employee.name}${employee.employeeCode ? ` · ${employee.employeeCode}` : ""}`;
const employeeKey = (employee) => `${employee.employeeType}:${employee.employeeId}`;
const formatDays = (halfUnits) => (Number(halfUnits || 0) / 2).toLocaleString(undefined, { maximumFractionDigits: 1 });
const getBasicPaise = (components, fields) => {
  const basic = components.find((component) =>
    component.type === "earning" && component.name.trim().toLowerCase() === "basic");
  if (!basic) return 0;
  return basic.calculation === "fixed_amount"
    ? parsePaise(fields[basic._id] || "0") || 0
    : 0;
};
const componentAmount = (component, fields, basicPaise) => {
  if (component.calculation === "fixed_amount") return parsePaise(fields[component._id] || "0");
  const rateBps = parseRateBps(fields[component._id] || "0");
  if (rateBps == null) return null;
  const numerator = BigInt(basicPaise) * BigInt(rateBps);
  return Number((numerator + 5000n) / 10000n);
};
const initialComponentFields = (components, salary) => Object.fromEntries(
  components.map((component) => {
    const previous = salary?.components?.find((item) =>
      String(item.componentId) === String(component._id));
    const value = component.calculation === "fixed_amount"
      ? previous?.amountPaise ?? component.defaultAmountPaise ?? 0
      : previous?.rateBps ?? component.defaultRateBps ?? 0;
    return [component._id, component.calculation === "fixed_amount"
      ? `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`
      : String(Number(value) / 100)];
  }),
);
const emptySalaryForm = {
  effectiveFrom: new Date().toISOString().slice(0, 10),
  bankHolderName: "",
  bankNumber: "",
  ifsc: "",
  pan: "",
  pfNumber: "",
  esiNumber: "",
  paymentMode: "bank_transfer",
};
const emptyItemForm = { type: "bonus", amount: "", reason: "" };
const emptyAdvanceForm = {
  employeeType: "",
  employeeId: "",
  amount: "",
  monthlyInstallment: "",
  startMonth: MONTH(),
  reason: "",
};
const blankStatutory = () => ({
  effectiveFrom: new Date().toISOString().slice(0, 10),
  pfEmployeeRate: "0",
  pfEmployerRate: "0",
  pfWageCeiling: "",
  esiEmployeeRate: "0",
  esiEmployerRate: "0",
  esiWageCeiling: "",
  professionalTaxSlabs: [{ from: "0", to: "", amount: "0" }],
});

const downloadBlob = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
};

export default function PayrollPage() {
  const roleName = useSelector((state) => state.auth.user?.roleName);
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS.some((item) => item.value === searchParams.get("tab"))
    ? searchParams.get("tab")
    : "runs";
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [runLockAction, setRunLockAction] = useState(null);
  const [saving, setSaving] = useState(false);
  const [month, setMonth] = useState(MONTH());
  const [report, setReport] = useState("payroll_register");
  const [runs, setRuns] = useState([]);
  const [salaryRows, setSalaryRows] = useState([]);
  const [components, setComponents] = useState([]);
  const [advances, setAdvances] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [reportRows, setReportRows] = useState([]);
  const [statutorySettings, setStatutorySettings] = useState([]);
  const [payrollSettings, setPayrollSettings] = useState({ releasePayslipsOnApproval: true, bankCsvNarration: "Salary {month}" });
  const [runDrawer, setRunDrawer] = useState(false);
  const [activeRun, setActiveRun] = useState(null);
  const [activeEmployee, setActiveEmployee] = useState(null);
  const [salaryDrawer, setSalaryDrawer] = useState(false);
  const [salaryDetail, setSalaryDetail] = useState(null);
  const [salaryDialog, setSalaryDialog] = useState(false);
  const [salaryForm, setSalaryForm] = useState(emptySalaryForm);
  const [salaryFields, setSalaryFields] = useState({});
  const [runDialog, setRunDialog] = useState(false);
  const [runMonth, setRunMonth] = useState(MONTH());
  const [itemDialog, setItemDialog] = useState(false);
  const [itemForm, setItemForm] = useState(emptyItemForm);
  const [advanceDialog, setAdvanceDialog] = useState(false);
  const [advanceForm, setAdvanceForm] = useState(emptyAdvanceForm);
  const [advanceCloseTarget, setAdvanceCloseTarget] = useState(null);
  const [advanceCloseReason, setAdvanceCloseReason] = useState("");
  const [paymentDialog, setPaymentDialog] = useState(false);
  const [paymentEmployee, setPaymentEmployee] = useState("");
  const [paymentForm, setPaymentForm] = useState({ paymentDate: new Date().toISOString().slice(0, 10), mode: "bank_transfer" });
  const [reopenDialog, setReopenDialog] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [statutoryDialog, setStatutoryDialog] = useState(false);
  const [statutoryForm, setStatutoryForm] = useState(blankStatutory);

  const loadRuns = useCallback(async () => {
    const response = await API.get("/payroll/runs");
    setRuns(readData(response));
  }, []);

  const loadPage = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (tab === "runs" || tab === "payslips") {
        await loadRuns();
      } else if (tab === "salary") {
        const [salaryResponse, componentResponse] = await Promise.all([
          API.get("/payroll/salary-structures"),
          API.get("/payroll/components"),
        ]);
        setSalaryRows(readData(salaryResponse));
        setComponents(readData(componentResponse));
      } else if (tab === "advances") {
        const [advanceResponse, employeeResponse] = await Promise.all([
          API.get("/payroll/advances"),
          API.get("/payroll/employees"),
        ]);
        setAdvances(readData(advanceResponse));
        setEmployees(readData(employeeResponse));
      } else if (tab === "reports") {
        const response = await API.get("/payroll/reports", { params: { report, month } });
        setReportRows(readData(response));
      } else if (tab === "settings") {
        const [componentResponse, statutoryResponse, settingsResponse] = await Promise.all([
          API.get("/payroll/components"),
          API.get("/payroll/statutory-settings"),
          API.get("/payroll/settings"),
        ]);
        setComponents(readData(componentResponse));
        setStatutorySettings(readData(statutoryResponse));
        setPayrollSettings(settingsResponse.data.data);
      }
    } catch (requestError) {
      const message = errorMessage(requestError, "Unable to load payroll records");
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [loadRuns, month, report, tab]);

  useEffect(() => {
    const timer = window.setTimeout(loadPage, 0);
    return () => window.clearTimeout(timer);
  }, [loadPage]);

  const changeTab = (next) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", next);
    setSearchParams(params);
  };
  const openRun = async (row) => {
    setActiveEmployee(null);
    try {
      const response = await API.get(`/payroll/runs/${row._id}`);
      setActiveRun(response.data.data);
      setRunDrawer(true);
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to load payroll run"));
    }
  };
  const runAction = async (action, body = {}) => {
    if (!activeRun) return;
    setSaving(true);
    try {
      const response = await API.post(`/payroll/runs/${activeRun._id}/${action}`, body);
      setActiveRun(response.data.data);
      setActiveEmployee(null);
      await loadRuns();
      notify.success(action === "calculate" ? "Payroll calculated" : action === "approve" ? "Payroll approved" : "Payroll updated");
      return true;
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to update payroll run"));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const createRun = async () => {
    setSaving(true);
    try {
      const response = await API.post("/payroll/runs", { month: runMonth });
      setRunDialog(false);
      setRunMonth(MONTH());
      await loadRuns();
      setActiveRun(response.data.data);
      setRunDrawer(true);
      notify.success("Payroll run started");
      return true;
    } catch (requestError) {
      const message = errorMessage(requestError, "Unable to start payroll run");
      notify.error(message);
      setError(message);
      setRunLockAction(requestError.response?.data?.action || null);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const openSalary = async (row) => {
    try {
      const response = await API.get(`/payroll/salary-structures/${row.employeeType}/${row.employeeId}`);
      setSalaryDetail(response.data.data);
      setSalaryDrawer(true);
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to load salary history"));
    }
  };
  const startSalaryRevision = () => {
    const latest = salaryDetail?.history?.[0];
    setSalaryForm({
      ...emptySalaryForm,
      bankHolderName: latest?.bankAccount?.holderName || "",
      bankNumber: latest?.bankAccount?.number || "",
      ifsc: latest?.bankAccount?.ifsc || "",
      pan: latest?.pan || "",
      pfNumber: latest?.pfNumber || "",
      esiNumber: latest?.esiNumber || "",
      paymentMode: latest?.paymentMode || "bank_transfer",
    });
    setSalaryFields(initialComponentFields(
      components.filter((component) => component.active),
      latest,
    ));
    setSalaryDialog(true);
  };
  const salaryGross = useMemo(() => {
    const activeComponents = components.filter((component) => component.active && component.type === "earning");
    const basicPaise = getBasicPaise(activeComponents, salaryFields);
    return activeComponents.reduce((total, component) =>
      total + (componentAmount(component, salaryFields, basicPaise) || 0), 0);
  }, [components, salaryFields]);
  const saveSalaryRevision = async () => {
    const employee = salaryDetail?.employee;
    if (!employee) return false;
    const activeComponents = components.filter((component) => component.active);
    const basicPaise = getBasicPaise(activeComponents, salaryFields);
    const salaryComponents = [];
    for (const component of activeComponents) {
      const amount = componentAmount(component, salaryFields, basicPaise);
      if (amount == null) {
        notify.error(`Enter a valid amount or rate for ${component.name}`);
        return false;
      }
      salaryComponents.push({
        componentId: component._id,
        ...(component.calculation === "fixed_amount"
          ? { amountPaise: parsePaise(salaryFields[component._id] || "0") }
          : { rateBps: parseRateBps(salaryFields[component._id] || "0") }),
      });
    }
    if (salaryGross <= 0) {
      notify.error("Add a positive Basic or earning amount before saving");
      return false;
    }
    setSaving(true);
    try {
      await API.post("/payroll/salary-structures", {
        employeeType: employee.employeeType,
        employeeId: employee.employeeId,
        effectiveFrom: salaryForm.effectiveFrom,
        grossPaise: salaryGross,
        components: salaryComponents,
        bankAccount: {
          holderName: salaryForm.bankHolderName,
          number: salaryForm.bankNumber,
          ifsc: salaryForm.ifsc,
        },
        pan: salaryForm.pan,
        pfNumber: salaryForm.pfNumber,
        esiNumber: salaryForm.esiNumber,
        paymentMode: salaryForm.paymentMode,
      });
      setSalaryDialog(false);
      await loadPage();
      await openSalary({ employeeType: employee.employeeType, employeeId: employee.employeeId });
      notify.success("Salary revision saved");
      return true;
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to save salary revision"));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const addOneTimeItem = async () => {
    if (!activeRun || !activeEmployee) return false;
    const amountPaise = parsePaise(itemForm.amount);
    if (amountPaise == null || amountPaise <= 0) {
      notify.error("Enter a valid amount greater than zero");
      return false;
    }
    setSaving(true);
    try {
      const response = await API.post(`/payroll/runs/${activeRun._id}/items`, {
        employeeType: activeEmployee.employeeType,
        employeeId: activeEmployee.employeeId,
        type: itemForm.type,
        amountPaise,
        reason: itemForm.reason,
      });
      setActiveRun(response.data.data);
      setItemDialog(false);
      setActiveEmployee(null);
      notify.success("One-time payroll item added");
      return true;
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to add payroll item"));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const openAdvanceDialog = async () => {
    try {
      const response = await API.get("/payroll/employees");
      setEmployees(readData(response));
      setAdvanceForm(emptyAdvanceForm);
      setAdvanceDialog(true);
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to load employees"));
    }
  };
  const createAdvance = async () => {
    const amountPaise = parsePaise(advanceForm.amount);
    const monthlyInstallmentPaise = parsePaise(advanceForm.monthlyInstallment);
    if (amountPaise == null || amountPaise <= 0 || monthlyInstallmentPaise == null || monthlyInstallmentPaise <= 0) {
      notify.error("Enter valid advance and installment amounts");
      return false;
    }
    setSaving(true);
    try {
      await API.post("/payroll/advances", {
        employeeType: advanceForm.employeeType,
        employeeId: advanceForm.employeeId,
        amountPaise,
        monthlyInstallmentPaise,
        startMonth: advanceForm.startMonth,
        reason: advanceForm.reason,
      });
      setAdvanceDialog(false);
      await loadPage();
      notify.success("Advance schedule created");
      return true;
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to create advance"));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const closeAdvance = async () => {
    if (!advanceCloseTarget || !advanceCloseReason.trim()) {
      notify.error("A reason is required to close an advance early");
      return false;
    }
    try {
      await API.patch(`/payroll/advances/${advanceCloseTarget._id}/close`, { reason: advanceCloseReason });
      setAdvanceCloseTarget(null);
      setAdvanceCloseReason("");
      await loadPage();
      notify.success("Advance closed");
      return true;
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to close advance"));
      return false;
    }
  };
  const savePayment = async () => {
    const body = { ...paymentForm };
    if (paymentEmployee) {
      const employee = activeRun?.employees?.find((row) => employeeKey(row) === paymentEmployee);
      body.employeeId = employee?.employeeId;
      body.employeeType = employee?.employeeType;
    }
    if (await runAction("payment", body)) setPaymentDialog(false);
  };
  const saveReopen = async () => {
    if (!reopenReason.trim()) {
      notify.error("A reason is required to reopen payroll");
      return false;
    }
    if (!await runAction("reopen", { reason: reopenReason })) return false;
    setReopenDialog(false);
    setReopenReason("");
    return true;
  };
  const downloadRunFile = async (run, suffix, filename) => {
    try {
      const response = await API.get(`/payroll/runs/${run._id}/${suffix}`, { responseType: "blob" });
      downloadBlob(response.data, filename);
      notify.success("Download ready");
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to download payroll file"));
    }
  };
  const exportReport = async () => {
    try {
      const response = await API.get("/payroll/reports/export.csv", {
        params: { report, month },
        responseType: "blob",
      });
      downloadBlob(response.data, `payroll-${report}-${month}.csv`);
      notify.success("Payroll report exported");
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to export report"));
    }
  };
  const saveStatutory = async () => {
    const fields = [
      ["pfEmployeeRate", "pfEmployeeRateBps"],
      ["pfEmployerRate", "pfEmployerRateBps"],
      ["esiEmployeeRate", "esiEmployeeRateBps"],
      ["esiEmployerRate", "esiEmployerRateBps"],
    ];
    const rates = {};
    for (const [source, target] of fields) {
      const parsed = parseRateBps(statutoryForm[source]);
      if (parsed == null) {
        notify.error("Enter statutory rates between 0 and 100 percent");
        return false;
      }
      rates[target] = parsed;
    }
    const ceiling = (value) => value === "" ? null : parsePaise(value);
    const pfWageCeilingPaise = ceiling(statutoryForm.pfWageCeiling);
    const esiWageCeilingPaise = ceiling(statutoryForm.esiWageCeiling);
    if ((statutoryForm.pfWageCeiling && pfWageCeilingPaise == null) ||
      (statutoryForm.esiWageCeiling && esiWageCeilingPaise == null)) {
      notify.error("Enter valid wage ceilings");
      return false;
    }
    const professionalTaxSlabs = [];
    for (const [index, slab] of statutoryForm.professionalTaxSlabs.entries()) {
      const fromPaise = parsePaise(slab.from);
      const toPaise = slab.to === "" ? null : parsePaise(slab.to);
      const amountPaise = parsePaise(slab.amount);
      if (fromPaise == null || amountPaise == null || (slab.to !== "" && toPaise == null)) {
        notify.error(`Enter valid amounts for professional tax slab ${index + 1}`);
        return false;
      }
      professionalTaxSlabs.push({ fromPaise, toPaise, amountPaise });
    }
    setSaving(true);
    try {
      await API.put("/payroll/statutory-settings", {
        effectiveFrom: statutoryForm.effectiveFrom,
        ...rates,
        pfWageCeilingPaise,
        esiWageCeilingPaise,
        professionalTaxSlabs,
      });
      setStatutoryDialog(false);
      await loadPage();
      notify.success("Effective-dated statutory settings saved");
      return true;
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to save statutory settings"));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const saveReleaseSetting = async (enabled) => {
    try {
      const response = await API.put("/payroll/settings", {
        ...payrollSettings,
        releasePayslipsOnApproval: enabled,
      });
      setPayrollSettings(response.data.data);
      notify.success("Payroll settings saved");
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to save payroll settings"));
    }
  };
  const saveComponent = async (component, updates) => {
    try {
      await API.put(`/payroll/components/${component._id}`, updates);
      await loadPage();
      notify.success("Salary component updated");
    } catch (requestError) {
      notify.error(errorMessage(requestError, "Unable to update salary component"));
    }
  };
  const openStatutoryDialog = () => {
    const current = statutorySettings[0];
    setStatutoryForm(current ? {
      effectiveFrom: current.effectiveFrom,
      pfEmployeeRate: formatPercentBps(current.pfEmployeeRateBps).replace("%", ""),
      pfEmployerRate: formatPercentBps(current.pfEmployerRateBps).replace("%", ""),
      pfWageCeiling: current.pfWageCeilingPaise == null ? "" : formatPaise(current.pfWageCeilingPaise).replace(/[₹,]/g, ""),
      esiEmployeeRate: formatPercentBps(current.esiEmployeeRateBps).replace("%", ""),
      esiEmployerRate: formatPercentBps(current.esiEmployerRateBps).replace("%", ""),
      esiWageCeiling: current.esiWageCeilingPaise == null ? "" : formatPaise(current.esiWageCeilingPaise).replace(/[₹,]/g, ""),
      professionalTaxSlabs: current.professionalTaxSlabs?.length
        ? current.professionalTaxSlabs.map((slab) => ({
          from: `${Math.floor(slab.fromPaise / 100)}.${String(slab.fromPaise % 100).padStart(2, "0")}`,
          to: slab.toPaise == null ? "" : `${Math.floor(slab.toPaise / 100)}.${String(slab.toPaise % 100).padStart(2, "0")}`,
          amount: `${Math.floor(slab.amountPaise / 100)}.${String(slab.amountPaise % 100).padStart(2, "0")}`,
        }))
        : blankStatutory().professionalTaxSlabs,
    } : blankStatutory());
    setStatutoryDialog(true);
  };
  const addStatutorySlab = () => setStatutoryForm((current) => ({
    ...current,
    professionalTaxSlabs: [...current.professionalTaxSlabs, { from: "0", to: "", amount: "0" }],
  }));
  const updateSlab = (index, field, value) => setStatutoryForm((current) => ({
    ...current,
    professionalTaxSlabs: current.professionalTaxSlabs.map((slab, itemIndex) =>
      itemIndex === index ? { ...slab, [field]: value } : slab),
  }));

  const runColumns = [
    { field: "month", header: "Month" },
    { field: "status", header: "Status", body: (row) => <StatusBadge>{formatPayrollStatus(row.status)}</StatusBadge> },
    { field: "employees.length", header: "Employees", body: (row) => row.employees?.length || 0 },
    { field: "totalGrossPaise", header: "Gross", body: (row) => formatPaise(row.totalGrossPaise) },
    { field: "totalDeductionsPaise", header: "Deductions", body: (row) => formatPaise(row.totalDeductionsPaise) },
    { field: "totalNetPaise", header: "Net pay", body: (row) => formatPaise(row.totalNetPaise) },
    { field: "view", header: "View", body: (row) => (
      <IconButton icon={<FiEye aria-hidden="true" />} aria-label={`View payroll run ${row.month}`} onClick={() => openRun(row)} />
    ) },
  ];
  const salaryColumns = [
    { field: "name", header: "Employee", body: (row) => (
      <div><p className="font-medium text-[var(--color-text)]">{row.name}</p><p className="text-xs text-muted">{row.employeeCode || "No employee ID"} · {row.designation}</p></div>
    ) },
    { field: "department", header: "Department", body: (row) => row.department || "—" },
    { field: "grossPaise", header: "Current gross", body: (row) => row.grossPaise == null ? "—" : formatPaise(row.grossPaise) },
    { field: "status", header: "Status", body: (row) => <StatusBadge>{formatPayrollStatus(row.status)}</StatusBadge> },
    { field: "bankAccount", header: "Bank details", body: (row) => (
      <span className={row.missingBankDetails ? "text-[var(--color-warning)]" : "text-muted"}>
        {row.missingBankDetails ? "Missing" : row.bankAccount.number}
      </span>
    ) },
    { field: "view", header: "View", body: (row) => (
      <IconButton icon={<FiEye aria-hidden="true" />} aria-label={`View salary structure for ${row.name}`} onClick={() => openSalary(row)} />
    ) },
  ];
  const advanceColumns = [
    { field: "employee.name", header: "Employee", body: (row) => row.employee ? employeeName(row.employee) : row.employeeId },
    { field: "reason", header: "Reason" },
    { field: "amountPaise", header: "Original amount", body: (row) => formatPaise(row.amountPaise) },
    { field: "monthlyInstallmentPaise", header: "Monthly installment", body: (row) => formatPaise(row.monthlyInstallmentPaise) },
    { field: "balancePaise", header: "Balance", body: (row) => formatPaise(row.balancePaise) },
    { field: "startMonth", header: "Start month" },
    { field: "status", header: "Status", body: (row) => <StatusBadge>{formatPayrollStatus(row.status)}</StatusBadge> },
    { field: "actions", header: "Actions", body: (row) => row.status === "active" ? (
      <SecondaryButton className="min-h-8 px-2 py-1 text-xs" onClick={() => { setAdvanceCloseTarget(row); setAdvanceCloseReason(""); }}>Close early</SecondaryButton>
    ) : <span className="text-xs text-muted">{row.closeReason || "Closed"}</span> },
  ];
  const reportColumns = useMemo(() => reportRows.length
    ? Object.keys(reportRows[0]).map((field) => ({
      field,
      header: field.replace(/([A-Z])/g, " $1").replace(/Paise/g, "(paise)").replace(/^./, (letter) => letter.toUpperCase()),
      body: (row) => field.toLowerCase().includes("paise")
        ? formatPaise(row[field])
        : /status/i.test(field)
          ? formatPayrollStatus(row[field])
          : row[field] ?? "—",
    }))
    : [], [reportRows]);

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Payroll"
        subtitle="Manage salary structures, monthly payroll, advances, and payslips."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Payroll"]}
        actions={tab === "runs" ? (
          <PrimaryButton icon={<FiPlus aria-hidden="true" />} onClick={() => setRunDialog(true)}>Start payroll run</PrimaryButton>
        ) : null}
      />
      <Tabs tabs={TABS} value={tab} onChange={changeTab} />
      {error && <div role="alert" className="rounded-card border border-danger/20 bg-danger/10 p-4 text-sm text-danger">
        {error}
        {runLockAction && <p className="mt-2"><Link className="font-semibold underline" to={runLockAction.path}>{runLockAction.label}</Link></p>}
      </div>}

      {tab === "runs" && (
        <section className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Payroll month" value={month} icon={<FiRefreshCw />} />
            <StatCard label="Runs this academic year" value={runs.length} loading={loading} icon={<FiSettings />} />
            <StatCard label="Latest status" value={formatPayrollStatus(runs[0]?.status || "not_started")} loading={loading} tag={formatPayrollStatus(runs[0]?.status || "not_started")} />
          </div>
          <PremiumDataTable
            title="Monthly payroll runs"
            subtitle="A locked Staff Attendance month is required before a payroll run can start."
            columns={runColumns}
            data={runs}
            loading={loading}
            error={error}
            onRetry={loadPage}
            onAdd={() => setRunDialog(true)}
            addLabel="Start payroll run"
            permissionModule="payroll"
            hideExport
            onRowClick={openRun}
            emptyTitle="No payroll runs"
            emptyMessage="Start a run after Staff Attendance for the month is locked."
            searchPlaceholder="Search payroll month"
          />
        </section>
      )}

      {tab === "salary" && (
        <PremiumDataTable
          title="Salary structure"
          subtitle="Salary revisions are effective-dated; previous structures remain in history."
          columns={salaryColumns}
          data={salaryRows}
          loading={loading}
          error={error}
          onRetry={loadPage}
          permissionModule="payroll"
          hideExport
          onRowClick={openSalary}
          globalFilterFields={["name", "employeeCode", "designation", "department", "status"]}
          emptyTitle="No employees found"
          emptyMessage="Active teachers and staff appear here."
        />
      )}

      {tab === "advances" && (
        <PremiumDataTable
          title="Advances and loans"
          subtitle="Active balances are recovered automatically from calculated payroll, up to the remaining balance."
          columns={advanceColumns}
          data={advances}
          loading={loading}
          error={error}
          onRetry={loadPage}
          onAdd={openAdvanceDialog}
          addLabel="Add advance"
          permissionModule="payroll"
          hideExport
          globalFilterFields={["reason", "employee.name", "startMonth", "status"]}
          emptyTitle="No advances"
          emptyMessage="Create an advance schedule to track installments and balance."
        />
      )}

      {tab === "payslips" && (
        <PremiumDataTable
          title="Payslips"
          subtitle="Payslips use the stored payroll run snapshot and are available after approval."
          columns={[
            ...runColumns.slice(0, 2),
            { field: "totalNetPaise", header: "Net pay total", body: (row) => formatPaise(row.totalNetPaise) },
            { field: "downloads", header: "Downloads", body: (row) => (
              ["approved", "paid"].includes(row.status) ? (
                <SecondaryButton className="min-h-8 px-2 py-1 text-xs" onClick={() => downloadRunFile(row, "payslips.zip", `payslips-${row.month}.zip`)}>Bulk ZIP</SecondaryButton>
              ) : <span className="text-xs text-muted">Available after approval</span>
            ) },
          ]}
          data={runs}
          loading={loading}
          error={error}
          onRetry={loadPage}
          permissionModule="payroll"
          hideExport
          emptyTitle="No payslips"
          emptyMessage="Approved payroll run payslips are listed here."
        />
      )}

      {tab === "reports" && (
        <PremiumDataTable
          title="Payroll reports"
          subtitle="Export reports as CSV. Monetary values are represented in paise."
          columns={reportColumns}
          data={reportRows}
          loading={loading}
          error={error}
          onRetry={loadPage}
          onExport={exportReport}
          hideExport={false}
          permissionModule="payroll"
          searchPlaceholder="Search report rows"
          globalFilterFields={reportColumns.map((column) => column.field)}
          filters={(
            <div className="flex flex-wrap gap-2">
              <Select label="Report" value={report} onChange={(event) => setReport(event.target.value)} className="min-w-52">
                <option value="payroll_register">Payroll register</option>
                <option value="department_cost">Department-wise cost</option>
                <option value="pf_esi">PF and ESI statement</option>
                <option value="professional_tax">Professional tax</option>
                <option value="advances">Advance balances</option>
                <option value="salary_revisions">Salary revisions</option>
                <option value="attendance_vs_pay">Attendance vs pay</option>
              </Select>
              {!["advances", "salary_revisions"].includes(report) && (
                <Input label="Month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
              )}
            </div>
          )}
          emptyTitle="No report rows"
          emptyMessage="Select a month with an approved payroll run."
        />
      )}

      {tab === "settings" && (
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="space-y-4 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-card sm:p-5">
            <div>
              <h2 className="premium-heading font-semibold">Statutory settings</h2>
              <p className="mt-1 text-sm text-muted">Effective-dated rates and ceilings are applied by the payroll month.</p>
            </div>
            <p className="rounded-[var(--radius-control)] bg-[var(--color-app-bg)] p-3 text-sm text-muted">Confirm these rates with your accountant.</p>
            {statutorySettings.length ? (
              <div className="space-y-2">
                {statutorySettings.map((setting) => (
                  <div key={setting._id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--color-border)] p-3">
                    <div><p className="font-medium">{setting.effectiveFrom}</p><p className="text-xs text-muted">PF employee {formatPercentBps(setting.pfEmployeeRateBps)} · ESI employee {formatPercentBps(setting.esiEmployeeRateBps)} · {setting.professionalTaxSlabs?.length || 0} PT slabs</p></div>
                    <SecondaryButton className="min-h-8 px-2 py-1 text-xs" onClick={openStatutoryDialog}>Revise</SecondaryButton>
                  </div>
                ))}
              </div>
            ) : <p className="text-sm text-muted">No statutory rates configured; deductions default to zero until settings are added.</p>}
            <PrimaryButton onClick={openStatutoryDialog} icon={<FiPlus aria-hidden="true" />}>Add effective rates</PrimaryButton>
          </section>
          <section className="space-y-4 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-card sm:p-5">
            <div>
              <h2 className="premium-heading font-semibold">Payroll release and components</h2>
              <p className="mt-1 text-sm text-muted">Manage payslip release timing and active salary component defaults.</p>
            </div>
            <label className="flex items-start gap-3 rounded-[var(--radius-control)] border border-[var(--color-border)] p-3">
              <input
                type="checkbox"
                checked={Boolean(payrollSettings.releasePayslipsOnApproval)}
                onChange={(event) => saveReleaseSetting(event.target.checked)}
                className="mt-1"
              />
              <span><span className="block font-medium">Release payslips after approval</span><span className="text-sm text-muted">When off, employees see payslips only after their run is marked Paid.</span></span>
            </label>
            <Input label="Bank CSV narration" value={payrollSettings.bankCsvNarration || ""} onChange={(event) => setPayrollSettings((current) => ({ ...current, bankCsvNarration: event.target.value }))} />
            <SecondaryButton onClick={() => saveReleaseSetting(Boolean(payrollSettings.releasePayslipsOnApproval))}>Save payroll settings</SecondaryButton>
            <div className="max-h-72 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--color-border)]">
              {components.map((component) => (
                <div key={component._id} className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] p-3 last:border-0">
                  <div><p className="font-medium">{component.name}</p><p className="text-xs text-muted">{component.type.replace("_", " ")} · {component.calculation === "fixed_amount" ? "Fixed amount" : "Percent of basic"}</p></div>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(component.active)} onChange={(event) => saveComponent(component, { active: event.target.checked })} /> Active</label>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      <DetailDrawer
        visible={runDrawer && Boolean(activeRun)}
        onHide={() => { setRunDrawer(false); setActiveRun(null); setActiveEmployee(null); }}
        title={`Payroll · ${activeRun?.month || ""}`}
        status={formatPayrollStatus(activeRun?.status)}
        ariaLabel="Payroll run details"
        actions={activeRun && (
          <div className="flex w-full flex-wrap justify-end gap-2">
            {["draft", "calculated"].includes(activeRun.status) && (
              <>
                <SecondaryButton disabled={saving} onClick={() => runAction("calculate")}>{activeRun.status === "calculated" ? "Recalculate" : "Calculate"}</SecondaryButton>
                {activeRun.status === "calculated" && ["Branch Admin", "Org Admin"].includes(roleName) && (
                  <PrimaryButton loading={saving} onClick={() => runAction("approve")}>Approve payroll</PrimaryButton>
                )}
              </>
            )}
            {["approved", "paid"].includes(activeRun.status) && (
              <>
                <SecondaryButton onClick={() => downloadRunFile(activeRun, "bank-transfer.csv", `payroll-${activeRun.month}-bank-transfer.csv`)} icon={<FiDownload aria-hidden="true" />}>Bank CSV</SecondaryButton>
                <SecondaryButton onClick={() => downloadRunFile(activeRun, "payslips.zip", `payslips-${activeRun.month}.zip`)}>Payslips ZIP</SecondaryButton>
                {activeRun.status === "approved" && <PrimaryButton onClick={() => { setPaymentEmployee(""); setPaymentDialog(true); }}>Mark paid</PrimaryButton>}
                {activeRun.status === "approved" && roleName === "Org Admin" && <SecondaryButton onClick={() => setReopenDialog(true)}>Reopen</SecondaryButton>}
              </>
            )}
            {["draft", "calculated"].includes(activeRun.status) && <IconButton icon={<FiX aria-hidden="true" />} aria-label="Cancel payroll run" onClick={() => runAction("cancel")} />}
          </div>
        )}
      >
        {activeRun && (
          <div className="space-y-4 p-4">
            <div className="grid grid-cols-3 gap-2">
              <StatCard label="Gross" value={formatPaise(activeRun.totalGrossPaise)} />
              <StatCard label="Deductions" value={formatPaise(activeRun.totalDeductionsPaise)} />
              <StatCard label="Net" value={formatPaise(activeRun.totalNetPaise)} />
            </div>
            {activeRun.status === "draft" && <p className="rounded-[var(--radius-control)] bg-[var(--color-app-bg)] p-3 text-sm text-muted">Calculate this draft to create the employee preview. Recalculation retains one-time items.</p>}
            {activeRun.employees?.length > 0 && (
              <div className="overflow-x-auto rounded-[var(--radius-control)] border border-[var(--color-border)]">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="sticky top-0 bg-[var(--color-app-bg)] text-xs uppercase text-muted">
                    <tr>{["Employee", "Paid days", "LOP", "Gross", "Deductions", "Net", "Payment"].map((heading) => <th key={heading} className="px-3 py-2">{heading}</th>)}<th className="px-3 py-2">Actions</th></tr>
                  </thead>
                  <tbody>
                    {activeRun.employees.map((employee) => (
                      <tr key={employeeKey(employee)} onClick={() => setActiveEmployee(employee)} className="cursor-pointer border-t border-[var(--color-border)] hover:bg-[var(--color-app-bg)]">
                        <td className="px-3 py-2"><p className="font-medium">{employee.name}</p><p className="text-xs text-muted">{employee.employeeCode || employee.designation}</p></td>
                        <td className="px-3 py-2">{formatDays(employee.paidDayHalfUnits)}</td>
                        <td className="px-3 py-2">{formatDays(employee.lopDayHalfUnits)}</td>
                        <td className="px-3 py-2">{formatPaise(employee.grossPaise)}</td>
                        <td className="px-3 py-2">{formatPaise(employee.deductionsPaise)}</td>
                        <td className="px-3 py-2 font-semibold">{formatPaise(employee.netPaise)}</td>
                        <td className="px-3 py-2"><StatusBadge>{formatPayrollStatus(employee.paymentStatus)}</StatusBadge></td>
                        <td className="px-3 py-2">
                          <div className="flex gap-2">
                            {["draft", "calculated"].includes(activeRun.status) && <SecondaryButton className="min-h-8 px-2 py-1 text-xs" onClick={(event) => { event.stopPropagation(); setActiveEmployee(employee); setItemForm(emptyItemForm); setItemDialog(true); }}>Add item</SecondaryButton>}
                            {activeRun.status === "approved" && employee.paymentStatus !== "paid" && <SecondaryButton className="min-h-8 px-2 py-1 text-xs" onClick={(event) => { event.stopPropagation(); setPaymentEmployee(employeeKey(employee)); setPaymentDialog(true); }}>Mark paid</SecondaryButton>}
                            {["approved", "paid"].includes(activeRun.status) && <IconButton icon={<FiDownload aria-hidden="true" />} aria-label={`Download payslip for ${employee.name}`} size="sm" onClick={(event) => { event.stopPropagation(); downloadRunFile(activeRun, `payslips/${employee.employeeId}.pdf`, `payslip-${activeRun.month}-${employee.employeeCode || employee.employeeId}.pdf`); }} />}
                          </div>
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t border-[var(--color-border)] bg-[var(--color-app-bg)] font-semibold">
                      <td className="px-3 py-2">Totals</td><td /><td /><td className="px-3 py-2">{formatPaise(activeRun.totalGrossPaise)}</td><td className="px-3 py-2">{formatPaise(activeRun.totalDeductionsPaise)}</td><td className="px-3 py-2">{formatPaise(activeRun.totalNetPaise)}</td><td /><td />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            {activeRun.employees?.some((employee) => employee.warnings?.length) && (
              <section className="space-y-2 rounded-[var(--radius-control)] border border-[var(--color-warning)]/30 p-3">
                <h3 className="font-semibold">Warnings</h3>
                {activeRun.employees.filter((employee) => employee.warnings?.length).map((employee) => (
                  <p key={employeeKey(employee)} className="text-sm text-muted">{employee.name}: {employee.warnings.join("; ")}</p>
                ))}
              </section>
            )}
            {activeEmployee && (
              <section className="space-y-3 rounded-[var(--radius-control)] border border-[var(--color-border)] p-3" aria-label={`Calculation breakdown for ${activeEmployee.name}`}>
                <div className="flex items-start justify-between gap-2">
                  <div><h3 className="font-semibold">{activeEmployee.name}</h3><p className="text-xs text-muted">Calculation breakdown · {formatDays(activeEmployee.paidDayHalfUnits)} paid / {formatDays(activeEmployee.lopDayHalfUnits)} LOP days</p></div>
                  <IconButton icon={<FiX aria-hidden="true" />} aria-label="Close employee calculation breakdown" size="sm" onClick={() => setActiveEmployee(null)} />
                </div>
                <AmountBreakdown title="Earnings" rows={activeEmployee.earnings} />
                <AmountBreakdown title="Deductions" rows={activeEmployee.deductions} />
                <AmountBreakdown title="Employer contributions" rows={activeEmployee.employerContributions} />
                {activeEmployee.oneTimeItems?.length > 0 && <AmountBreakdown title="One-time items" rows={activeEmployee.oneTimeItems} />}
                {activeEmployee.warnings?.map((warning) => <p key={warning} className="text-sm text-[var(--color-warning)]">{warning}</p>)}
              </section>
            )}
          </div>
        )}
      </DetailDrawer>

      <DetailDrawer
        visible={salaryDrawer && Boolean(salaryDetail)}
        onHide={() => { setSalaryDrawer(false); setSalaryDetail(null); }}
        title={salaryDetail?.employee?.name || "Salary structure"}
        status={salaryDetail?.history?.length ? "Active" : "Structure missing"}
        ariaLabel="Salary structure details"
        actions={<PrimaryButton onClick={startSalaryRevision} icon={<FiPlus aria-hidden="true" />}>Revise salary</PrimaryButton>}
      >
        {salaryDetail && (
          <div className="space-y-5 p-4">
            <div className="rounded-[var(--radius-control)] bg-[var(--color-app-bg)] p-3 text-sm">
              <p>{salaryDetail.employee.designation} · {salaryDetail.employee.employeeCode || "No employee ID"}</p>
              <p className="mt-1 text-muted">{salaryDetail.employee.department || "Department not set"}</p>
            </div>
            <section>
              <h3 className="mb-2 font-semibold">Current components</h3>
              {salaryDetail.history?.[0] ? (
                <AmountBreakdown title={`Gross · effective ${salaryDetail.history[0].effectiveFrom}`} rows={salaryDetail.history[0].components.map((item) => ({
                  name: item.name,
                  amountPaise: item.calculation === "fixed_amount" ? item.amountPaise : componentAmount(item, { [item.componentId]: String(Number(item.rateBps) / 100) }, salaryDetail.history[0].components.find((entry) => entry.name.toLowerCase() === "basic")?.amountPaise || 0),
                }))} />
              ) : <p className="text-sm text-muted">No salary structure exists for this employee.</p>}
            </section>
            <section>
              <h3 className="mb-2 font-semibold">Salary revision history</h3>
              <div className="max-h-72 space-y-2 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--color-border)] p-3">
                {salaryDetail.history?.length ? salaryDetail.history.map((salary) => (
                  <article key={salary._id} className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] pb-2 last:border-0">
                    <div><p className="font-medium">{salary.effectiveFrom}</p><p className="text-xs text-muted">{salary.components.length} components · bank {salary.bankAccount?.number ? `****${salary.bankAccount.number.slice(-4)}` : "missing"}</p></div>
                    <span className="font-semibold">{formatPaise(salary.grossPaise)}</span>
                  </article>
                )) : <p className="text-sm text-muted">No salary revisions yet.</p>}
              </div>
            </section>
            {salaryDetail.history?.[0] && <p className="text-xs text-muted">PAN: {salaryDetail.history[0].pan ? `****${salaryDetail.history[0].pan.slice(-4)}` : "Not provided"} · PF and ESI numbers are stored in the salary record.</p>}
          </div>
        )}
      </DetailDrawer>

      <FormDialog visible={runDialog} onHide={() => setRunDialog(false)} title="Start payroll run" subtitle="Attendance must be locked for the selected month." onSubmit={createRun} saving={saving} submitLabel="Start run">
        <Input label="Payroll month *" type="month" required value={runMonth} onChange={(event) => setRunMonth(event.target.value)} />
      </FormDialog>

      <FormDialog visible={salaryDialog} onHide={() => setSalaryDialog(false)} title="Revise salary structure" subtitle={salaryDetail?.employee ? employeeName(salaryDetail.employee) : ""} onSubmit={saveSalaryRevision} saving={saving} submitLabel="Save revision" size="lg">
        <Input label="Employee" value={salaryDetail?.employee ? employeeName(salaryDetail.employee) : ""} readOnly />
        <Input label="Effective from *" type="date" required value={salaryForm.effectiveFrom} onChange={(event) => setSalaryForm((current) => ({ ...current, effectiveFrom: event.target.value }))} />
        <div className="md:col-span-2 rounded-[var(--radius-control)] border border-[var(--color-border)] p-3">
          <h3 className="mb-3 font-semibold">Salary components</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {components.filter((component) => component.active).map((component) => (
              <Input
                key={component._id}
                label={`${component.name}${component.type === "earning" ? " (earning)" : component.type === "deduction" ? " (deduction)" : " (employer)"}`}
                type="number"
                min="0"
                step={component.calculation === "fixed_amount" ? "0.01" : "0.01"}
                value={salaryFields[component._id] ?? "0"}
                onChange={(event) => setSalaryFields((current) => ({ ...current, [component._id]: event.target.value }))}
                hint={component.calculation === "fixed_amount" ? "Amount in rupees" : "Percent of Basic"}
              />
            ))}
          </div>
          <p className="mt-3 font-semibold">Monthly gross: {formatPaise(salaryGross)}</p>
        </div>
        <Input label="Bank account holder" value={salaryForm.bankHolderName} onChange={(event) => setSalaryForm((current) => ({ ...current, bankHolderName: event.target.value }))} />
        <Input label="Bank account number" value={salaryForm.bankNumber} onChange={(event) => setSalaryForm((current) => ({ ...current, bankNumber: event.target.value }))} />
        <Input label="IFSC" value={salaryForm.ifsc} onChange={(event) => setSalaryForm((current) => ({ ...current, ifsc: event.target.value }))} />
        <Input label="PAN" value={salaryForm.pan} onChange={(event) => setSalaryForm((current) => ({ ...current, pan: event.target.value }))} />
        <Input label="PF number" value={salaryForm.pfNumber} onChange={(event) => setSalaryForm((current) => ({ ...current, pfNumber: event.target.value }))} />
        <Input label="ESI number" value={salaryForm.esiNumber} onChange={(event) => setSalaryForm((current) => ({ ...current, esiNumber: event.target.value }))} />
        <Select label="Payment mode" value={salaryForm.paymentMode} onChange={(event) => setSalaryForm((current) => ({ ...current, paymentMode: event.target.value }))}>
          <option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="other">Other</option>
        </Select>
      </FormDialog>

      <FormDialog visible={itemDialog} onHide={() => setItemDialog(false)} title="Add one-time payroll item" subtitle={activeEmployee?.name} onSubmit={addOneTimeItem} saving={saving} submitLabel="Add item">
        <Select label="Item type *" required value={itemForm.type} onChange={(event) => setItemForm((current) => ({ ...current, type: event.target.value }))}>
          <option value="bonus">Bonus</option><option value="arrears">Arrears</option><option value="deduction">Deduction</option><option value="reimbursement">Reimbursement</option>
        </Select>
        <Input label="Amount (rupees) *" type="number" min="0.01" step="0.01" required value={itemForm.amount} onChange={(event) => setItemForm((current) => ({ ...current, amount: event.target.value }))} />
        <div className="md:col-span-2"><Input label="Reason *" required maxLength={500} value={itemForm.reason} onChange={(event) => setItemForm((current) => ({ ...current, reason: event.target.value }))} /></div>
      </FormDialog>

      <FormDialog visible={advanceDialog} onHide={() => setAdvanceDialog(false)} title="Create advance schedule" subtitle="The balance is recovered automatically in future payroll runs." onSubmit={createAdvance} saving={saving} submitLabel="Create advance">
        <Select label="Employee *" required value={employeeKey({ employeeType: advanceForm.employeeType, employeeId: advanceForm.employeeId })} onChange={(event) => {
          const employee = employees.find((item) => employeeKey(item) === event.target.value);
          setAdvanceForm((current) => ({ ...current, employeeType: employee?.employeeType || "", employeeId: employee?.employeeId || "" }));
        }}>
          <option value=":">Choose employee</option>
          {employees.map((employee) => <option key={employeeKey(employee)} value={employeeKey(employee)}>{employeeName(employee)} · {employee.designation}</option>)}
        </Select>
        <Input label="Total amount (rupees) *" type="number" min="0.01" step="0.01" required value={advanceForm.amount} onChange={(event) => setAdvanceForm((current) => ({ ...current, amount: event.target.value }))} />
        <Input label="Monthly installment (rupees) *" type="number" min="0.01" step="0.01" required value={advanceForm.monthlyInstallment} onChange={(event) => setAdvanceForm((current) => ({ ...current, monthlyInstallment: event.target.value }))} />
        <Input label="Start month *" type="month" required value={advanceForm.startMonth} onChange={(event) => setAdvanceForm((current) => ({ ...current, startMonth: event.target.value }))} />
        <div className="md:col-span-2"><Input label="Reason *" required maxLength={500} value={advanceForm.reason} onChange={(event) => setAdvanceForm((current) => ({ ...current, reason: event.target.value }))} /></div>
      </FormDialog>

      <FormDialog visible={Boolean(advanceCloseTarget)} onHide={() => setAdvanceCloseTarget(null)} title="Close advance early" subtitle={advanceCloseTarget?.employee?.name} onSubmit={closeAdvance} submitLabel="Close advance">
        <div className="md:col-span-2"><Input label="Reason *" required maxLength={500} value={advanceCloseReason} onChange={(event) => setAdvanceCloseReason(event.target.value)} /></div>
      </FormDialog>

      <FormDialog visible={paymentDialog} onHide={() => setPaymentDialog(false)} title="Mark payroll paid" subtitle={paymentEmployee ? activeRun?.employees?.find((employee) => employeeKey(employee) === paymentEmployee)?.name : activeRun?.month} onSubmit={savePayment} saving={saving} submitLabel="Mark paid">
        {!paymentEmployee && <p className="md:col-span-2 text-sm text-muted">This records payment for every unpaid employee in the run.</p>}
        <Input label="Payment date *" type="date" required value={paymentForm.paymentDate} onChange={(event) => setPaymentForm((current) => ({ ...current, paymentDate: event.target.value }))} />
        <Select label="Payment mode *" required value={paymentForm.mode} onChange={(event) => setPaymentForm((current) => ({ ...current, mode: event.target.value }))}>
          <option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="other">Other</option>
        </Select>
      </FormDialog>

      <FormDialog visible={reopenDialog} onHide={() => setReopenDialog(false)} title="Reopen approved payroll" subtitle="Reopening is audited and requires a reason." onSubmit={saveReopen} saving={saving} submitLabel="Reopen run">
        <div className="md:col-span-2"><Input label="Reason *" required maxLength={500} value={reopenReason} onChange={(event) => setReopenReason(event.target.value)} /></div>
      </FormDialog>

      <FormDialog visible={statutoryDialog} onHide={() => setStatutoryDialog(false)} title="Statutory rates and limits" subtitle="Use the effective date applicable to your school; confirm these rates with your accountant." onSubmit={saveStatutory} saving={saving} submitLabel="Save settings" size="lg">
        <Input label="Effective from *" type="date" required value={statutoryForm.effectiveFrom} onChange={(event) => setStatutoryForm((current) => ({ ...current, effectiveFrom: event.target.value }))} />
        <Input label="PF employee rate (%)" type="number" min="0" max="100" step="0.01" value={statutoryForm.pfEmployeeRate} onChange={(event) => setStatutoryForm((current) => ({ ...current, pfEmployeeRate: event.target.value }))} />
        <Input label="PF employer rate (%)" type="number" min="0" max="100" step="0.01" value={statutoryForm.pfEmployerRate} onChange={(event) => setStatutoryForm((current) => ({ ...current, pfEmployerRate: event.target.value }))} />
        <Input label="PF wage ceiling (rupees)" type="number" min="0" step="0.01" value={statutoryForm.pfWageCeiling} onChange={(event) => setStatutoryForm((current) => ({ ...current, pfWageCeiling: event.target.value }))} hint="Leave blank for no ceiling" />
        <Input label="ESI employee rate (%)" type="number" min="0" max="100" step="0.01" value={statutoryForm.esiEmployeeRate} onChange={(event) => setStatutoryForm((current) => ({ ...current, esiEmployeeRate: event.target.value }))} />
        <Input label="ESI employer rate (%)" type="number" min="0" max="100" step="0.01" value={statutoryForm.esiEmployerRate} onChange={(event) => setStatutoryForm((current) => ({ ...current, esiEmployerRate: event.target.value }))} />
        <Input label="ESI wage ceiling (rupees)" type="number" min="0" step="0.01" value={statutoryForm.esiWageCeiling} onChange={(event) => setStatutoryForm((current) => ({ ...current, esiWageCeiling: event.target.value }))} hint="Leave blank for no ceiling" />
        <div className="md:col-span-2 space-y-3">
          <div className="flex items-center justify-between"><h3 className="font-semibold">Professional tax slabs</h3><SecondaryButton onClick={addStatutorySlab}>Add slab</SecondaryButton></div>
          {statutoryForm.professionalTaxSlabs.map((slab, index) => (
            <div key={`slab-${index}`} className="grid gap-3 rounded-[var(--radius-control)] border border-[var(--color-border)] p-3 sm:grid-cols-3">
              <Input label="From (rupees)" type="number" min="0" step="0.01" value={slab.from} onChange={(event) => updateSlab(index, "from", event.target.value)} />
              <Input label="To (rupees)" type="number" min="0" step="0.01" value={slab.to} onChange={(event) => updateSlab(index, "to", event.target.value)} hint="Blank means no upper limit" />
              <Input label="Tax (rupees)" type="number" min="0" step="0.01" value={slab.amount} onChange={(event) => updateSlab(index, "amount", event.target.value)} />
            </div>
          ))}
        </div>
      </FormDialog>
    </section>
  );
}

function AmountBreakdown({ title, rows = [] }) {
  return (
    <div>
      <h4 className="mb-1 text-sm font-semibold">{title}</h4>
      <div className="divide-y divide-[var(--color-border)] rounded-[var(--radius-control)] border border-[var(--color-border)] px-3">
        {rows.length ? rows.map((row, index) => (
          <div key={`${row.name}-${index}`} className="flex items-start justify-between gap-3 py-2 text-sm">
            <span>{row.name || row.type}{row.reason ? <span className="block text-xs text-muted">{row.reason}</span> : null}</span>
            <span className="shrink-0 font-medium">{formatPaise(row.amountPaise)}</span>
          </div>
        )) : <p className="py-2 text-sm text-muted">None</p>}
      </div>
    </div>
  );
}
