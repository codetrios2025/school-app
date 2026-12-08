import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { jsPDF } from "jspdf";
import API from "../../services/api";
import PageHeader from "../../components/UI/PageHeader";
import PremiumDataTable from "../../components/UI/PremiumDataTable";
import FormDialog from "../../components/UI/FormDialog";
import ConfirmPopup from "../../components/UI/ConfirmPopup";
import IconButton from "../../components/UI/IconButton";
import PrimaryButton from "../../components/UI/PrimaryButton";
import SecondaryButton from "../../components/UI/SecondaryButton";
import StatCard from "../../components/UI/StatCard";
import Input from "../../components/UI/Input";
import { EmailInput, EntityNameInput, NameInput, PhoneInput } from "../../components/UI/ValidatedInputs";
import Select from "../../components/UI/Select";
import SingleSelect from "../../components/UI/SingleSelect";
import { PersonCell, StatusBadge, DateCell, CurrencyCell } from "../../components/UI/tableTemplates";
import { notify } from "../../utils/toast.jsx";
import { loginSuccess } from "../../features/auth/authSlice";
import Tabs from "../../components/UI/Tabs";
import {
  FiActivity,
  FiBookOpen,
  FiBriefcase,
  FiCreditCard,
  FiDollarSign,
  FiFileText,
  FiLifeBuoy,
  FiPlus,
  FiTrash2,
  FiSettings,
  FiUsers,
} from "react-icons/fi";

const sections = {
  organizations: {
    title: "Organizations",
    endpoint: "/platform/organizations",
    columns: [
      {
        field: "name",
        header: "Organization",
        body: (row) => <PersonCell name={row.name} subtext={row.slug} />,
        style: { minWidth: "16rem" },
      },
      {
        field: "type",
        header: "Type",
        body: (row) => <span className="text-table-cell text-[var(--color-text)]">{row.type === "group" ? "Group" : "Independent"}</span>,
      },
      {
        field: "branchCount",
        header: "Branches",
        body: (row) => <span className="text-table-cell tabular-nums text-[var(--color-text)]">{row.branchCount ?? 0}</span>,
      },
      { header: "Plan", body: (row) => row.subscription?.planId?.name || "—" },
      { field: "status", header: "Status", body: (row) => <StatusBadge status={row.status} /> },
      { header: "Students", body: (row) => <span className="text-table-cell tabular-nums text-[var(--color-text)]">{row.studentCount ?? "—"}</span> },
      { field: "createdAt", header: "Created", body: (row) => <DateCell value={row.createdAt} />, style: { minWidth: "10rem" } },
    ],
    fields: [
      ["name", "Organization name"], ["type", "Organization type"], ["planId", "Plan"],
      ["contactName", "Contact name"], ["contactEmail", "Contact email"],
      ["adminName", "First admin name"], ["adminEmail", "First admin email"],
    ],
    addLabel: "Onboard organization",
  },
  branches: {
    title: "Branches",
    endpoint: "/platform/branches",
    columns: [
      { header: "Organization", body: (row) => row.organizationId?.name || "—" },
      ["name", "Branch"], ["slug", "Slug"], ["status", "Status"], ["isMain", "Main branch"],
    ],
    fields: [["organizationId", "Organization ID"], ["name", "Branch name"], ["slug", "Branch slug"]],
  },
  subscriptions: {
    title: "Subscriptions",
    endpoint: "/platform/subscriptions",
    columns: [
      { header: "Organization", body: (row) => row.organizationId?.name || "—" },
      { header: "Plan", body: (row) => row.planId?.name || "—" },
      { header: "Extra branches", body: (row) => Number(row.extraBranches) || 0 },
      ["status", "Status"], ["startDate", "Start date"], ["endDate", "End date"],
      { header: "Plan change request", body: (row) => row.planChangeRequest?.requestedPlanId?.name || "—" },
      { header: "Request status", body: (row) => row.planChangeRequest ? <StatusBadge status={row.planChangeRequest.status} /> : "—" },
      { header: "Preferred start", body: (row) => row.planChangeRequest ? <DateCell value={row.planChangeRequest.preferredStartDate} /> : "—" },
    ],
  },
  plans: {
    title: "Plans & Pricing",
    endpoint: "/platform/plans",
    columns: [["name", "Plan"], ["price", "Price"], ["billingCycle", "Billing cycle"], ["trialDays", "Trial days"], ["isActive", "Active"]],
    fields: [["name", "Plan name"], ["price", "Price"], ["billingCycle", "Billing cycle"], ["trialDays", "Trial days"]],
    buildPayload: (values) => ({
      name: values.name,
      price: Number(values.price),
      billingCycle: values.billingCycle || "monthly",
      trialDays: Number(values.trialDays || 0),
      includedModules: values.includedModules || [],
      isUnlimited: Boolean(values.isUnlimited),
      quotas: {
        monthlySms: Number(values.monthlySmsLimit || 1000),
        monthlyWhatsapp: Number(values.monthlyWhatsappLimit || 1000),
      },
      limits: {
        branches: Number(values.branchLimit || 1),
        students: Number(values.studentLimit || 500),
        teachers: Number(values.teacherLimit || 50),
        storageGb: Number(values.storageLimit || 5),
        backups: Number(values.backupLimit || 7),
      },
    }),
  },
  invoices: {
    title: "Payments & Invoices",
    endpoint: "/platform/invoices",
    columns: [
      ["invoiceNumber", "Invoice"], { header: "Organization", body: (row) => row.organizationId?.name || "—" },
      ["total", "Total"], ["status", "Status"], ["dueDate", "Due date"],
    ],
    fields: [
      ["organizationId", "Organization"], ["billingName", "Billing name"],
      ["billingEmail", "Billing email"], ["billingPhone", "Billing phone"],
      ["billingAddress", "Billing address"], ["issuedAt", "Issue date"],
      ["dueDate", "Due date"], ["gstPercent", "GST percentage"],
    ],
    buildPayload: (values) => ({
      organizationId: values.organizationId,
      subscriptionId: values.subscriptionId || undefined,
      billingName: values.billingName,
      billingEmail: values.billingEmail,
      billingPhone: values.billingPhone,
      billingAddress: values.billingAddress,
      issuedAt: values.issuedAt,
      dueDate: values.dueDate,
      gstPercent: Number(values.gstPercent),
      items: (values.items || []).map((item) => ({
        description: item.description,
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
      })),
    }),
    addLabel: "Create invoice",
  },
  users: {
    title: "Platform Users",
    endpoint: "/platform/users",
    columns: [["name", "Name"], ["email", "Email"], ["role", "Role"], ["status", "Status"]],
    fields: [["name", "Name"], ["email", "Email"], ["password", "Temporary password"], ["role", "Role"]],
  },
  tickets: {
    title: "Support Tickets",
    endpoint: "/platform/tickets",
    columns: [
      { header: "Organization", body: (row) => row.organizationId?.name || "—" },
      ["subject", "Subject"], ["priority", "Priority"], ["category", "Category"], ["status", "Status"],
    ],
  },
  modules: {
    title: "Module / Feature Control",
    endpoint: "/platform/modules",
    columns: [["name", "Module"], ["key", "Key"], ["group", "Group"], ["status", "Status"], ["defaultEnabled", "Included by default"]],
  },
  "audit-logs": {
    title: "Audit Logs",
    endpoint: "/platform/audit-logs",
    columns: [
      ["createdAt", "Time"],
      { field: "actorEmail", header: "Actor", body: (row) => row.actorName || row.actorEmail || "—" },
      ["organizationId", "Organization"], ["scope", "Scope"], ["action", "Action"],
      ["targetType", "Target"], ["targetId", "Target ID"], ["ip", "IP address"],
    ],
  },
  backups: {
    title: "Organization Backups",
    endpoint: "/platform/backups",
    addLabel: "Trigger backup",
    fields: [["organizationId", "Organization ID"]],
    columns: [
      ["organizationName", "Organization"], ["slug", "Slug"], ["lastBackupAt", "Last backup"],
      ["status", "Status"], ["fileSize", "Size (bytes)"], ["checksum", "SHA-256"],
    ],
  },
  reports: {
    title: "Platform Reports",
    endpoint: "/platform/reports",
    columns: [
      { header: "Plan distribution", body: (row) => JSON.stringify(row.planDistribution || {}) },
      { header: "Organization usage", body: (row) => `${row.usage?.length || 0} organizations` },
      { header: "SMS / WhatsApp this month", body: (row) => {
        const total = (row.usage || []).reduce((counts, item) => ({
          sms: counts.sms + (item.communication?.sms || 0),
          whatsapp: counts.whatsapp + (item.communication?.whatsapp || 0),
        }), { sms: 0, whatsapp: 0 });
        return `${total.sms} / ${total.whatsapp}`;
      } },
      { header: "Expiring subscriptions", body: (row) => String(row.expiringSubscriptions?.length || 0) },
    ],
  },
  settings: {
    title: "System Settings",
    endpoint: "/platform/settings",
    method: "patch",
    columns: [["platformName", "Platform name"], ["defaultTrialDays", "Default trial days"], ["gstPercent", "GST %"], ["invoicePrefix", "Invoice prefix"], ["maintenanceMode", "Maintenance mode"]],
    fields: [
      ["platformName", "Platform name"], ["platformLogoUrl", "Platform logo URL"],
      ["defaultTrialDays", "Default trial days"], ["gstPercent", "GST percentage"],
      ["invoicePrefix", "Invoice prefix"], ["paymentBankDetails", "Payment bank details"],
      ["paymentUpiId", "UPI ID"], ["paymentContact", "Payment contact"],
    ],
  },
};

const fieldValue = (row, field) => {
  const value = field.split(".").reduce((current, key) => current?.[key], row);
  if (value == null || value === "") return "—";
  if (["createdAt", "updatedAt", "startDate", "endDate", "dueDate", "issuedAt", "paidAt"].includes(field)) {
    return <DateCell value={value} />;
  }
  if (["price", "total", "subtotal", "gstAmount"].includes(field)) {
    return <CurrencyCell value={value} />;
  }
  if (["status", "priority"].includes(field)) {
    return <StatusBadge status={value} />;
  }
  if (["isActive", "active", "isMain", "defaultEnabled", "comingSoon", "maintenanceMode"].includes(field)) {
    return <StatusBadge status={typeof value === "boolean" ? (value ? "Active" : "Inactive") : String(value)} />;
  }
  if (value instanceof Date || /^\d{4}-\d{2}-\d{2}T/.test(String(value))) return new Date(value).toLocaleDateString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
};

export default function PlatformSection({ section }) {
  const config = sections[section];
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { token, user } = useSelector((state) => state.auth);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({});
  const [editingRow, setEditingRow] = useState(null);
  const [detailRow, setDetailRow] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [deleteName, setDeleteName] = useState("");
  const [actionDialog, setActionDialog] = useState(null);
  const [actionForm, setActionForm] = useState({});
  const [plans, setPlans] = useState([]);
  const [invoiceOrganizations, setInvoiceOrganizations] = useState([]);
  const [invoiceGstPercent, setInvoiceGstPercent] = useState(18);
  const [ticketDetail, setTicketDetail] = useState(null);
  const [ticketReply, setTicketReply] = useState("");
  const [ticketLoading, setTicketLoading] = useState(false);
  const [credentials, setCredentials] = useState(null);
  const [catalogModules, setCatalogModules] = useState([]);
  const [syncingModules, setSyncingModules] = useState(false);
  const [search, setSearch] = useState("");
  const [auditOrganizationFilter, setAuditOrganizationFilter] = useState("");
  const [userTab, setUserTab] = useState("users");
  const [subscriptionTab, setSubscriptionTab] = useState("subscriptions");
  const [platformRoles, setPlatformRoles] = useState([]);
  const [platformRoleMenuItems, setPlatformRoleMenuItems] = useState([]);
  const [platformRoleActions, setPlatformRoleActions] = useState([]);
  const [platformRolesLoading, setPlatformRolesLoading] = useState(false);
  const [platformRolesError, setPlatformRolesError] = useState("");
  const [platformRoleRefresh, setPlatformRoleRefresh] = useState(0);
  const [syncingRoles, setSyncingRoles] = useState(false);

  const canPlatformPermission = useCallback((permission) =>
    user?.role === "super_admin" ||
    user?.permissions?.includes("*") ||
    user?.permissions?.includes(permission), [user]);

  const fetchRows = useCallback(async () => {
    if (!config) return;
    const response = await API.get(config.endpoint, {
      ...(section === "audit-logs" && auditOrganizationFilter
        ? { params: { organizationId: auditOrganizationFilter } }
        : {}),
    });
    const payload = response.data.data;
    return Array.isArray(payload) ? payload : [payload];
  }, [auditOrganizationFilter, config, section]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await fetchRows());
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load records");
    } finally {
      setLoading(false);
    }
  }, [fetchRows]);

  const syncModules = async () => {
    setSyncingModules(true);
    try {
      const { data } = await API.post("/platform/modules/sync");
      const modules = data.data.modules || [];
      setRows(modules);
      setCatalogModules(modules);
      setError("");
      const { created = 0, filled = 0, skipped = 0 } = data.data.summary || {};
      notify.success(`Module catalog synced: ${created} created, ${filled} completed, ${skipped} unchanged.`);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to sync modules");
    } finally {
      setSyncingModules(false);
    }
  };

  const syncRoles = async () => {
    setSyncingRoles(true);
    try {
      const { data } = await API.post("/platform/roles/sync");
      setPlatformRoles(data.data.roles || []);
      setPlatformRolesError("");
      setPlatformRoleRefresh((value) => value + 1);
      notify.success("Platform roles synced.");
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to sync platform roles");
    } finally {
      setSyncingRoles(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetchRows()
      .then((data) => {
        if (active) setRows(data || []);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || "Unable to load records");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [fetchRows, location.key]);

  useEffect(() => {
    if (section !== "plans") return undefined;
    let active = true;
    API.get("/platform/modules")
      .then((response) => {
        if (active) setCatalogModules(response.data.data || []);
      })
      .catch((requestError) => {
        if (active) notify.error(requestError.response?.data?.message || "Unable to load plan modules");
      });
    return () => { active = false; };
  }, [section]);

  useEffect(() => {
    if (section !== "organizations" || !canPlatformPermission("organizations:create")) return undefined;
    let active = true;
    API.get("/platform/plans", { params: { availableForNewOrganizations: true } })
      .then(({ data }) => {
        if (active) setPlans(data.data || []);
      })
      .catch((requestError) => {
        if (active) notify.error(requestError.response?.data?.message || "Unable to load active plans");
      });
    return () => { active = false; };
  }, [section, canPlatformPermission]);

  useEffect(() => {
    if (section !== "invoices") return undefined;
    let active = true;
    Promise.all([
      API.get("/platform/organizations"),
      API.get("/platform/invoices/settings"),
    ])
      .then(([organizationsResponse, settingsResponse]) => {
        if (!active) return;
        setInvoiceOrganizations(organizationsResponse.data.data || []);
        setInvoiceGstPercent(Number(settingsResponse.data.data?.gstPercent ?? 18));
      })
      .catch((requestError) => {
        if (active) notify.error(requestError.response?.data?.message || "Unable to load invoice setup details");
      });
    return () => { active = false; };
  }, [section]);

  useEffect(() => {
    if (section !== "users") return undefined;
    let active = true;
    API.get("/platform/roles")
      .then(({ data }) => {
        if (!active) return;
        const result = data.data || {};
        setPlatformRoles(result.roles || []);
        setPlatformRoleMenuItems(result.menuItems || []);
        setPlatformRoleActions(result.actions || []);
      })
      .catch((requestError) => {
        if (active) {
          setPlatformRolesError(
            requestError.response?.data?.message || "Unable to load platform roles",
          );
        }
      })
      .finally(() => {
        if (active) setPlatformRolesLoading(false);
      });
    return () => { active = false; };
  }, [section, userTab, platformRoleRefresh]);

  const startImpersonation = useCallback(async (organization) => {
    try {
      const response = await API.post(`/platform/organizations/${organization._id}/impersonate`);
      sessionStorage.setItem("platformOriginToken", token);
      sessionStorage.setItem("platformOriginUser", JSON.stringify(user));
      dispatch(loginSuccess(response.data.data));
      navigate("/dashboard");
      notify.success(`Impersonating ${organization.name}`);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to start impersonation");
    }
  }, [dispatch, navigate, token, user]);

  const exportReport = async () => {
    try {
      const response = await API.get("/platform/reports", {
        params: { format: "csv" },
        responseType: "blob",
      });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = "platform-usage-report.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to export report");
    }
  };

  const recordManualPayment = useCallback(async (invoice) => {
    try {
      await API.post(`/platform/invoices/${invoice._id}/payments`, {
        amount: invoice.total,
        paymentMethod: "manual",
        paidAt: new Date().toISOString(),
      });
      notify.success("Manual payment recorded");
      await load();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to record payment");
    }
  }, [load]);

  const downloadInvoicePdf = useCallback(async (invoice) => {
    try {
      const { data } = await API.get(`/platform/invoices/${invoice._id}/export`);
      invoice = data.data;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to download invoice");
      return;
    }
    const document = new jsPDF();
    document.setFontSize(18);
    document.text("Platform Invoice", 20, 22);
    document.setFontSize(12);
    document.text(`Invoice ${invoice.invoiceNumber}`, 20, 38);
    document.text(`Organization: ${invoice.organizationId?.name || "—"}`, 20, 48);
    document.text(`Issued: ${new Date(invoice.issuedAt).toLocaleDateString()}`, 20, 58);
    document.text(`Due: ${new Date(invoice.dueDate).toLocaleDateString()}`, 20, 68);
    let y = 88;
    for (const item of invoice.items || []) {
      if (y > 270) {
        document.addPage();
        y = 20;
      }
      document.text(`${item.description}  x ${item.quantity}  ${invoice.currency || "INR"} ${Number(item.amount).toFixed(2)}`, 20, y);
      y += 9;
    }
    y += 8;
    document.text(`Subtotal: ${invoice.currency || "INR"} ${Number(invoice.subtotal).toFixed(2)}`, 20, y);
    document.text(`GST (${invoice.gstPercent}%): ${invoice.currency || "INR"} ${Number(invoice.gstAmount).toFixed(2)}`, 20, y + 9);
    document.setFontSize(14);
    document.text(`Total: ${invoice.currency || "INR"} ${Number(invoice.total).toFixed(2)}`, 20, y + 22);
    document.save(`${invoice.invoiceNumber}.pdf`);
  }, []);

  const toggleModule = useCallback(async (module) => {
    try {
      await API.patch(`/platform/modules/${module.key}`, {
        defaultEnabled: !module.defaultEnabled,
      });
      notify.success(`${module.name} availability updated`);
      await load();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to update module");
    }
  }, [load]);

  const toggleOrganizationStatus = useCallback(async (organization) => {
    try {
      await API.patch(`/platform/organizations/${organization._id}`, {
        status: organization.status === "active" ? "suspended" : "active",
      });
      notify.success("Organization status updated");
      await load();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to update organization");
    }
  }, [load]);

  const togglePlatformUserStatus = useCallback(async (platformUser) => {
    try {
      await API.patch(`/platform/users/${platformUser._id}`, {
        status: platformUser.status === "active" ? "inactive" : "active",
      });
      notify.success("Platform user status updated");
      await load();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to update platform user");
    }
  }, [load]);

  const openEdit = (row) => {
    setEditingRow(row);
    setForm(section === "organizations" ? {
      name: row.name || "",
      contactName: row.contactName || "",
      contactEmail: row.contactEmail || "",
      contactPhone: row.contactPhone || "",
      type: row.type || "independent",
      status: row.status || "active",
    } : section === "branches" ? {
      name: row.name || "",
      slug: row.slug || "",
      address: row.address || "",
      phone: row.phone || "",
      email: row.email || "",
      status: row.status || "active",
    } : section === "plans" ? {
      name: row.name || "",
      description: row.description || "",
      price: row.price ?? 0,
      currency: row.currency || "INR",
      billingCycle: row.billingCycle || "monthly",
      trialDays: row.trialDays ?? 0,
      branchLimit: row.limits?.branches ?? 1,
      studentLimit: row.limits?.students ?? 500,
      teacherLimit: row.limits?.teachers ?? 50,
      storageLimit: row.limits?.storageGb ?? 5,
      backupLimit: row.limits?.backups ?? 7,
      monthlySmsLimit: row.quotas?.monthlySms ?? 1000,
      monthlyWhatsappLimit: row.quotas?.monthlyWhatsapp ?? 1000,
      isUnlimited: Boolean(row.isUnlimited),
      isActive: row.isActive !== false,
      includedModules: row.includedModules || [],
    } : section === "invoices" ? {
      items: (row.items?.length ? row.items : [{ description: "", quantity: 1, unitPrice: 0 }]).map((item) => ({
        description: item.description || "",
        quantity: item.quantity || 1,
        unitPrice: item.unitPrice ?? 0,
      })),
      dueDate: row.dueDate ? new Date(row.dueDate).toISOString().slice(0, 10) : "",
      gstPercent: row.gstPercent ?? 0,
    } : section === "users" ? {
      name: row.name || "",
      email: row.email || "",
      role: row.role || "support",
      status: row.status || "active",
    } : {});
    setDialogOpen(true);
  };

  const openTicket = async (row) => {
    setTicketLoading(true);
    setTicketDetail(null);
    setTicketReply("");
    try {
      const { data } = await API.get(`/platform/tickets/${row._id}`);
      setTicketDetail(data.data);
      setActionForm({
        status: data.data.status,
        priority: data.data.priority,
        assignedTo: data.data.assignedTo?._id || "",
      });
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to load ticket details");
    } finally {
      setTicketLoading(false);
    }
  };

  const saveTicket = async () => {
    if (!ticketDetail) return false;
    setSaving(true);
    try {
      await API.patch(`/platform/tickets/${ticketDetail._id}`, {
        status: actionForm.status,
        priority: actionForm.priority,
        assignedTo: actionForm.assignedTo || null,
      });
      if (ticketReply.trim()) {
        await API.post(`/platform/tickets/${ticketDetail._id}/replies`, { body: ticketReply.trim() });
      }
      setTicketReply("");
      const { data } = await API.get(`/platform/tickets/${ticketDetail._id}`);
      setTicketDetail(data.data);
      notify.success("Ticket updated");
      await load();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to update ticket");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const loadPlans = async () => {
    try {
      const { data } = await API.get("/platform/plans", {
        params: { availableForNewOrganizations: true },
      });
      setPlans(data.data || []);
      return data.data || [];
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to load plans");
      return [];
    }
  };

  const openSubscriptionAction = async (row, action) => {
    if (action === "change_plan") {
      const availablePlans = await loadPlans();
      if (!availablePlans.length) return;
      setActionForm({ planId: row.planId?._id || "" });
    } else if (action === "record_payment") {
      setActionForm({
        amount: String(row.total ?? ""),
        paymentMethod: "bank_transfer",
        paymentReference: "",
        paidAt: new Date().toISOString().slice(0, 10),
      });
    } else if (action === "approve_plan_request" || action === "reject_plan_request") {
      setActionForm({
        requestId: row.planChangeRequest?._id || "",
        decisionNote: "",
      });
    } else if (action === "set_extra_branches") {
      setActionForm({ extraBranches: String(Number(row.extraBranches) || 0) });
    } else {
      setActionForm({ days: "7" });
    }
    setActionDialog({ row, action });
  };

  const submitSubscriptionAction = async () => {
    if (!actionDialog) return false;
    setSaving(true);
    try {
      let response;
      if (actionDialog.action === "record_payment") {
        response = await API.post(`/platform/invoices/${actionDialog.row._id}/payments`, {
          amount: Number(actionForm.amount),
          paymentMethod: actionForm.paymentMethod,
          paymentReference: actionForm.paymentReference,
          paidAt: actionForm.paidAt,
        });
      } else if (["approve_plan_request", "reject_plan_request"].includes(actionDialog.action)) {
        response = await API.patch(`/platform/subscriptions/${actionDialog.row._id}/plan-change-request`, {
          requestId: actionForm.requestId,
          action: actionDialog.action === "approve_plan_request" ? "approve" : "reject",
          reason: actionForm.decisionNote,
          decisionNote: actionForm.decisionNote,
        });
        window.dispatchEvent(new Event("plan-requests-updated"));
      } else if (actionDialog.action === "set_extra_branches") {
        response = await API.patch(`/platform/subscriptions/${actionDialog.row._id}`, {
          action: "set_extra_branches",
          extraBranches: Number(actionForm.extraBranches),
        });
      } else {
        response = await API.patch(`/platform/subscriptions/${actionDialog.row._id}`, {
          action: actionDialog.action,
          ...(actionDialog.action === "change_plan"
            ? { planId: actionForm.planId }
            : { days: Number(actionForm.days) }),
        });
      }
      setActionDialog(null);
      const delivery = response.data.data?.delivery;
      notify.success(actionDialog.action === "record_payment"
        ? "Payment recorded"
        : actionDialog.action.includes("plan_request")
          ? "Plan-change request reviewed"
          : "Subscription updated");
      if (delivery && (!delivery.email?.sent || !delivery.notification?.created)) {
        notify.error([
          !delivery.email?.sent ? `Email: ${delivery.email?.error || "not sent"}` : "",
          !delivery.notification?.created ? `Notification: ${delivery.notification?.error || "not created"}` : "",
        ].filter(Boolean).join(" · "));
      }
      await load();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to update subscription");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const runConfirmedAction = async () => {
    if (!confirmAction) return;
    const { kind, row } = confirmAction;
    try {
      if (kind === "organization-delete") {
        await API.delete(`/platform/organizations/${row._id}`, { data: { confirmName: deleteName } });
        notify.success("Organization soft-deleted");
      } else if (kind === "branch-delete") {
        await API.delete(`/platform/branches/${row._id}`);
        notify.success("Branch deleted");
      } else if (kind === "plan-delete") {
        await API.delete(`/platform/plans/${row._id}`);
        notify.success("Plan deleted");
      } else if (kind === "invoice-void") {
        await API.post(`/platform/invoices/${row._id}/void`);
        notify.success("Invoice voided");
      } else if (kind === "subscription-renew" || kind === "subscription-suspend" || kind === "subscription-cancel") {
        await API.patch(`/platform/subscriptions/${row._id}`, {
          action: kind.replace("subscription-", ""),
        });
        notify.success("Subscription updated");
      } else if (kind === "ticket-close") {
        await API.patch(`/platform/tickets/${row._id}`, { status: "closed" });
        notify.success("Ticket closed");
      } else if (kind === "organization-status") {
        await toggleOrganizationStatus(row);
      } else if (kind === "branch-status") {
        await API.patch(`/platform/branches/${row._id}`, {
          status: row.status === "active" ? "suspended" : "active",
        });
        notify.success("Branch status updated");
      } else if (kind === "plan-status") {
        await API.patch(`/platform/plans/${row._id}`, { isActive: !row.isActive });
        notify.success("Plan status updated");
      } else if (kind === "invoice-paid") {
        await recordManualPayment(row);
      } else if (kind === "user-status") {
        await togglePlatformUserStatus(row);
      }
      setConfirmAction(null);
      setDeleteName("");
      await load();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to complete this action");
    }
  };

  const resetPlatformPassword = async (row) => {
    try {
      const { data } = await API.post(`/platform/users/${row._id}/reset-password`);
      setCredentials(data.data);
      notify.success("Temporary password generated");
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to reset platform user password");
    }
  };

  const savePlatformRole = async (role) => {
    try {
      const response = await API.patch(`/platform/roles/${role.role}`, {
        permissions: role.permissions,
      });
      setPlatformRoles((current) =>
        current.map((item) => item.role === role.role ? response.data.data : item),
      );
      notify.success(`${role.name} permissions updated`);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to update platform role");
    }
  };

  const toggleRolePermission = (role, permission) => {
    setPlatformRoles((current) =>
      current.map((item) => {
        if (item.role !== role.role) return item;
        const currentPermissions = item.permissions || [];
        const permissions = currentPermissions.includes(permission)
          ? currentPermissions.filter((value) => value !== permission)
          : [...currentPermissions, permission];
        return { ...item, permissions };
      }),
    );
  };

  const columns = useMemo(() => {
    const mapped = (config?.columns || []).map((column) => {
    if (Array.isArray(column)) {
      return { field: column[0], header: column[1], body: (row) => fieldValue(row, column[0]) };
    }
    return column;
    });
    return mapped;
  }, [config]);

  if (!config) return <p role="alert">This platform section is not available.</p>;

  const displayRows = section === "subscriptions" && subscriptionTab === "requests"
    ? rows.filter((row) => row.planChangeRequest?.status === "pending")
    : rows;
  const activeCount = displayRows.filter((row) => ["active", "paid", "success"].includes(String(row.status || "").toLowerCase())).length;
  const statCards = [
    { label: `Total ${config.title.toLowerCase()}`, value: displayRows.length, icon: section === "organizations" ? <FiBriefcase /> : section === "invoices" ? <FiDollarSign /> : section === "users" ? <FiUsers /> : <FiFileText /> },
    { label: "Active", value: activeCount, icon: <FiActivity /> },
    { label: "Showing", value: displayRows.length, icon: section === "subscriptions" ? <FiCreditCard /> : section === "support" ? undefined : <FiBookOpen /> },
  ];

  const rowActions = {
    getLabel: (row) => row.name || row.subject || row.invoiceNumber || row.email || row.title || "record",
    view: (row) => {
      if (section === "organizations") navigate(`/platform/organizations/${row._id}`);
      else if (section === "tickets") openTicket(row);
      else setDetailRow(row);
    },
    edit: (row) => openEdit(row),
    canEdit: (row) => (
      canPlatformPermission(`${section === "users" ? "platform_users" : section}:edit`) &&
      (
        ["organizations", "branches", "plans", "invoices", "users"].includes(section) &&
        (section !== "invoices" || row.status === "pending")
      )
    ),
    moreActions: (row) => {
      if (section === "organizations") {
        return [
          ...(canPlatformPermission("organizations:impersonate") ? [
            { label: "Login as Org Admin", onSelect: startImpersonation },
          ] : []),
          ...(canPlatformPermission("organizations:edit") ? [
            {
              label: row.status === "active" ? "Suspend organization" : "Activate organization",
              onSelect: () => setConfirmAction({ kind: "organization-status", row }),
            },
          ] : []),
          ...(canPlatformPermission("organizations:delete") ? [
            { label: "Delete organization", onSelect: () => { setDeleteName(""); setConfirmAction({ kind: "organization-delete", row }); } },
          ] : []),
        ];
      }
      if (section === "branches") {
        return [
          ...(canPlatformPermission("branches:edit") ? [{
            label: row.status === "active" ? "Suspend branch" : "Activate branch",
            onSelect: () => setConfirmAction({ kind: "branch-status", row }),
          }] : []),
          ...(canPlatformPermission("branches:delete") ? [{
            label: "Delete branch",
            onSelect: () => setConfirmAction({ kind: "branch-delete", row }),
          }] : []),
        ];
      }
      if (section === "plans") {
        return [
          ...(canPlatformPermission("plans:edit") ? [{
            label: row.isActive ? "Deactivate plan" : "Activate plan",
            onSelect: () => setConfirmAction({ kind: "plan-status", row }),
          }] : []),
          ...(canPlatformPermission("plans:delete") ? [{
            label: "Delete plan",
            onSelect: () => setConfirmAction({ kind: "plan-delete", row }),
          }] : []),
        ];
      }
      if (section === "subscriptions") {
        if (!canPlatformPermission("subscriptions:edit")) return [];
        if (subscriptionTab === "requests") {
          if (!row.planChangeRequest) return [];
          return [
            { label: `Approve ${row.planChangeRequest.requestedPlanId?.name || "request"}`, onSelect: () => openSubscriptionAction(row, "approve_plan_request") },
            { label: "Reject plan request", onSelect: () => openSubscriptionAction(row, "reject_plan_request") },
          ];
        }
        return [
          { label: "Change plan", onSelect: () => openSubscriptionAction(row, "change_plan") },
          { label: "Set extra branches", onSelect: () => openSubscriptionAction(row, "set_extra_branches") },
          ...(row.status === "trial" ? [{ label: "Extend trial", onSelect: () => openSubscriptionAction(row, "extend_trial") }] : []),
          ...(row.planChangeRequest ? [
            { label: `Approve request: ${row.planChangeRequest.requestedPlanId?.name || "plan"}`, onSelect: () => openSubscriptionAction(row, "approve_plan_request") },
            { label: "Reject plan request", onSelect: () => openSubscriptionAction(row, "reject_plan_request") },
          ] : []),
          { label: "Renew", onSelect: () => setConfirmAction({ kind: "subscription-renew", row }) },
          ...(row.status !== "suspended" ? [{ label: "Suspend", onSelect: () => setConfirmAction({ kind: "subscription-suspend", row }) }] : []),
          ...(row.status !== "cancelled" ? [{ label: "Cancel", onSelect: () => setConfirmAction({ kind: "subscription-cancel", row }) }] : []),
        ];
      }
      if (section === "users" && canPlatformPermission("platform_users:edit")) {
        return [
          ...(String(row._id) !== String(user?.id) ? [{
            label: row.status === "active" ? "Deactivate platform user" : "Activate platform user",
            onSelect: () => setConfirmAction({ kind: "user-status", row }),
          }] : []),
          { label: "Reset password", onSelect: resetPlatformPassword },
        ];
      }
      if (section === "invoices") {
        return [
          ...(canPlatformPermission("invoices:export") ? [{ label: "Download PDF", onSelect: downloadInvoicePdf }] : []),
          ...(row.status !== "paid" && row.status !== "void" && canPlatformPermission("invoices:edit") ? [
            { label: "Record payment", onSelect: () => openSubscriptionAction(row, "record_payment") },
          ] : []),
          ...(row.status !== "paid" && row.status !== "void" && canPlatformPermission("invoices:edit") ? [
            { label: "Void invoice", onSelect: () => setConfirmAction({ kind: "invoice-void", row }) },
          ] : []),
        ];
      }
      if (section === "tickets" && canPlatformPermission("support:edit")) {
        return row.status === "closed" ? [] : [{
          label: "Close ticket",
          onSelect: () => setConfirmAction({ kind: "ticket-close", row }),
        }];
      }
      if (section === "modules" && canPlatformPermission("modules:edit")) {
        return [{
          label: row.comingSoon ? "Coming soon" : row.defaultEnabled ? "Disable module" : "Enable module",
          disabled: row.comingSoon,
          onSelect: toggleModule,
        }];
      }
      return [];
    },
  };

  const openDialog = async () => {
    setEditingRow(null);
    let activePlans = plans;
    if (section === "organizations" && !activePlans.length) {
      activePlans = await loadPlans();
    }
    const now = new Date();
    const localDate = (date) => {
      const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
      return local.toISOString().slice(0, 10);
    };
    const trialPlan = activePlans.find((plan) => plan.name.toLowerCase() === "trial")
      || activePlans.find((plan) => Number(plan.trialDays) > 0);
    setForm(section === "organizations"
      ? {
        type: "independent",
        planId: trialPlan?._id || "",
      }
      : section === "invoices"
        ? {
          issuedAt: localDate(now),
          dueDate: localDate(new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)),
          gstPercent: invoiceGstPercent,
          items: [{ description: "", quantity: 1, unitPrice: "" }],
        }
        : section === "plans"
      ? {
        includedModules: catalogModules.filter((module) => module.defaultEnabled && !module.comingSoon).map((module) => module.key),
        monthlySmsLimit: 1000,
        monthlyWhatsappLimit: 1000,
      }
      : section === "settings"
        ? rows[0] || {}
        : {});
    setDialogOpen(true);
  };

  const canAdd = section === "settings"
    ? canPlatformPermission("settings:edit")
    : canPlatformPermission(`${section === "users" ? "platform_users" : section}:create`);

  const editFields = editingRow ? ({
    organizations: [
      ["name", "Organization name", "text"],
      ["contactName", "Contact name", "text"],
      ["contactEmail", "Contact email", "email"],
      ["contactPhone", "Contact phone", "text"],
    ],
    branches: [
      ["name", "Branch name", "text"],
      ["slug", "Branch code", "text"],
      ["address", "Address", "text"],
      ["phone", "Phone", "text"],
      ["email", "Email", "email"],
    ],
    plans: [
      ["name", "Plan name", "text"],
      ["description", "Description", "text"],
      ["price", "Price", "number"],
      ["currency", "Currency", "text"],
      ["trialDays", "Trial days", "number"],
      ["branchLimit", "Branch limit", "number"],
      ["studentLimit", "Student limit", "number"],
      ["teacherLimit", "Teacher limit", "number"],
      ["storageLimit", "Storage (GB)", "number"],
      ["backupLimit", "Backup retention (files)", "number"],
    ],
    invoices: [["dueDate", "Due date", "date"], ["gstPercent", "GST percentage", "number"]],
    users: [
      ["name", "Name", "text"],
      ["email", "Email", "email"],
      ...(!editingRow ? [["password", "Temporary password", "password"]] : []),
    ],
  }[section] || []) : config.fields;

  const selectedInvoiceOrganization = invoiceOrganizations.find(
    (organization) => String(organization._id) === String(form.organizationId || ""),
  );
  const invoiceSubtotal = (form.items || []).reduce(
    (total, item) => total + (Number(item.quantity) || 0) * (Number(item.unitPrice) || 0),
    0,
  );
  const invoiceGstAmount = invoiceSubtotal * (Number(form.gstPercent) || 0) / 100;
  const invoiceCurrency = selectedInvoiceOrganization?.subscription?.planId?.currency || "INR";
  const formattedInvoiceTotal = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: invoiceCurrency,
    maximumFractionDigits: 2,
  }).format(invoiceSubtotal + invoiceGstAmount);

  const submit = async () => {
    if (section === "invoices" && !editingRow && !form.organizationId) {
      notify.error("Select an organization for this invoice.");
      return false;
    }
    setSaving(true);
    try {
      let payload = config.buildPayload ? config.buildPayload(form) : form;
      let request;
      if (editingRow) {
        if (section === "invoices") {
          payload = {
            dueDate: form.dueDate,
            gstPercent: Number(form.gstPercent),
            items: (form.items || []).map((item) => ({
              description: item.description,
              quantity: Number(item.quantity),
              unitPrice: Number(item.unitPrice),
            })),
          };
        } else if (section === "plans") {
          payload = { ...payload, isActive: Boolean(form.isActive) };
        }
        request = API.patch(`${config.endpoint}/${editingRow._id}`, payload);
      } else {
        request = config.method === "patch"
          ? API.patch(config.endpoint, payload)
          : API.post(config.endpoint, payload);
      }
      const response = await request;
      if (section === "organizations" && !editingRow) setCredentials(response.data.data.firstAdmin);
      const delivery = section === "invoices" && !editingRow ? response.data.data.delivery : null;
      setDialogOpen(false);
      setEditingRow(null);
      notify.success(`${config.title} ${editingRow ? "updated" : "created"} successfully`);
      if (delivery && (!delivery.email?.sent || !delivery.notification?.created)) {
        notify.error([
          !delivery.email?.sent ? `Invoice created; email not sent: ${delivery.email?.error || "unknown error"}` : "",
          !delivery.notification?.created ? `Invoice created; in-app notification not created: ${delivery.notification?.error || "unknown error"}` : "",
        ].filter(Boolean).join(" · "));
      }
      await load();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to save changes");
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={config.title}
        subtitle={`Manage ${config.title.toLowerCase()} for the platform.`}
        breadcrumbs={[{ label: "Platform", to: "/platform/dashboard" }, config.title]}
        actions={section === "modules" && user?.role === "super_admin"
          ? <SecondaryButton disabled={syncingModules} onClick={syncModules}>{syncingModules ? "Syncing…" : "Sync modules"}</SecondaryButton>
          : section === "users" && userTab === "roles" && canPlatformPermission("platform_users:edit")
            ? <SecondaryButton disabled={syncingRoles} onClick={syncRoles}>{syncingRoles ? "Syncing…" : "Sync roles"}</SecondaryButton>
          : config.fields && canAdd && <PrimaryButton onClick={openDialog}>{config.addLabel || `Add ${config.title}`}</PrimaryButton>}
      />
      {section === "users" && (
        <Tabs
          value={userTab}
          onChange={(tab) => {
            setPlatformRolesError("");
            if (tab === "roles") setPlatformRolesLoading(true);
            setUserTab(tab);
          }}
          tabs={[
            { value: "users", label: "Platform Users" },
            { value: "roles", label: "Platform Roles" },
          ]}
        />
      )}
      {section === "subscriptions" && (
        <Tabs
          value={subscriptionTab}
          onChange={setSubscriptionTab}
          tabs={[
            { value: "subscriptions", label: "Subscriptions" },
            { value: "requests", label: `Plan requests${rows.filter((row) => row.planChangeRequest?.status === "pending").length ? ` (${rows.filter((row) => row.planChangeRequest?.status === "pending").length})` : ""}` },
          ]}
        />
      )}
      {section === "users" && userTab === "roles" ? (
        <div className="space-y-4">
          {platformRolesError ? (
            <div className="rounded-card border border-danger/30 bg-danger/5 p-4 text-sm text-danger" role="alert">
              <p>{platformRolesError}</p>
              <SecondaryButton
                className="mt-3"
                onClick={() => {
                  setPlatformRolesError("");
                  setPlatformRolesLoading(true);
                  setPlatformRoleRefresh((value) => value + 1);
                }}
              >
                Retry
              </SecondaryButton>
            </div>
          ) : platformRolesLoading ? (
            <div className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-6 text-sm text-muted" role="status">Loading platform roles…</div>
          ) : (
            platformRoles.map((role) => {
              const immutable = role.role === "super_admin";
              const canEditRole = !immutable && canPlatformPermission("platform_users:edit");
              return (
                <article key={role.role} className="overflow-hidden rounded-card border border-[var(--color-border)] bg-[var(--color-card)]">
                  <div className="flex flex-col gap-3 border-b border-[var(--color-border)] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="font-semibold text-[var(--color-text)]">{role.name}</h2>
                      <p className="mt-1 text-sm text-muted">{role.description}</p>
                    </div>
                    {canEditRole && <PrimaryButton onClick={() => savePlatformRole(role)}>Save permissions</PrimaryButton>}
                    {immutable && <StatusBadge status="Full access · locked" />}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-sm">
                      <thead className="bg-[var(--color-app-bg)] text-xs uppercase text-muted">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Platform menu</th>
                          {platformRoleActions.map((action) => <th key={action} className="px-3 py-3 text-center font-semibold">{action}</th>)}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-border)]">
                        {platformRoleMenuItems.map((menuItem) => (
                          <tr key={menuItem.key}>
                            <th scope="row" className="px-4 py-3 font-medium text-[var(--color-text)]">{menuItem.label}</th>
                            {platformRoleActions.map((action) => {
                              const permission = `${menuItem.key}:${action}`;
                              const checked = immutable || (role.permissions || []).includes(permission);
                              return (
                                <td key={action} className="px-3 py-3 text-center">
                                  <input
                                    aria-label={`${role.name}: ${menuItem.label} ${action}`}
                                    type="checkbox"
                                    checked={checked}
                                    disabled={!canEditRole}
                                    onChange={() => toggleRolePermission(role, permission)}
                                    className="h-4 w-4 rounded border-[var(--color-border)] accent-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
                                  />
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>
              );
            })
          )}
        </div>
      ) : (
      <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {statCards.map((stat) => (
          <StatCard key={stat.label} label={stat.label} value={loading ? "—" : stat.value} icon={stat.icon} loading={loading} />
        ))}
      </div>
      {credentials && (
        <section className="rounded-card border border-warning/40 bg-warning/5 p-4" role="status">
          <h2 className="font-semibold">First administrator credentials</h2>
          <p className="mt-1 text-sm text-muted">{credentials.name} · {credentials.email}</p>
          <p className="mt-2 font-mono text-sm">Temporary password: {credentials.temporaryPassword}</p>
          <p className="mt-1 text-xs text-muted">Copy and share this securely. It will not be shown again.</p>
          <button type="button" className="mt-2 text-sm font-medium text-[var(--color-accent)]" onClick={() => setCredentials(null)}>Dismiss</button>
        </section>
      )}
      <PremiumDataTable
        subtitle={`Search and manage ${config.title.toLowerCase()}.`}
        columns={columns}
        data={displayRows}
        loading={loading}
        onExport={section === "reports" && canPlatformPermission("reports:export") ? exportReport : undefined}
        hideExport={!canPlatformPermission(`${section === "users" ? "platform_users" : section}:export`)}
        error={error}
        onRetry={load}
        searchPlaceholder={`Search ${config.title.toLowerCase()}...`}
        searchValue={search}
        onSearchChange={setSearch}
        filters={
          <div className="flex items-center gap-2">
            {section === "audit-logs" && (
              <Input
                label="Organization ID"
                value={auditOrganizationFilter}
                onChange={(event) => setAuditOrganizationFilter(event.target.value)}
                placeholder="Filter school audit history"
                className="min-w-52"
              />
            )}
            <SecondaryButton
              disabled={!search && !auditOrganizationFilter}
              onClick={() => { setSearch(""); setAuditOrganizationFilter(""); }}
            >
              Reset
            </SecondaryButton>
          </div>
        }
        rowActions={section === "audit-logs" ? undefined : rowActions}
        globalFilterFields={columns.map((column) => column.filterField || column.field).filter(Boolean)}
        emptyTitle={section === "subscriptions" && subscriptionTab === "requests" ? "No pending plan requests" : section === "modules" && !error ? "Module catalog is empty" : `No ${config.title.toLowerCase()} yet`}
        emptyMessage={section === "subscriptions" && subscriptionTab === "requests" ? "Pending plan-change requests will appear here for review." : "There are no records to display."}
        emptyMessage={section === "modules" && !error
          ? "Sync modules to populate the platform catalog."
          : "New records will appear here."}
      />
      {(editingRow || (config.fields && canAdd)) && (
        <FormDialog
          visible={dialogOpen}
          onHide={() => { setDialogOpen(false); setEditingRow(null); }}
          title={editingRow ? `Edit ${config.title.slice(0, -1)}` : config.addLabel || `Add ${config.title}`}
          subtitle={editingRow ? "Update the record details." : undefined}
          onSubmit={submit}
          saving={saving}
          submitLabel={editingRow ? "Save changes" : "Save"}
        >
          {editFields.map(([name, label, explicitType]) => {
            const isPersonName = (section === "organizations" && ["contactName", "adminName"].includes(name)) ||
              (section === "users" && name === "name");
            const isEntityName = (section === "organizations" && name === "name") ||
              (section === "branches" && name === "name") ||
              (section === "plans" && name === "name") ||
              (section === "settings" && name === "platformName");
            const FieldInput = name.toLowerCase().includes("email")
              ? EmailInput
              : name.toLowerCase().includes("phone")
                ? PhoneInput
                : isPersonName
                  ? NameInput
                  : isEntityName
                    ? EntityNameInput
                    : Input;
            return (
            section === "organizations" && name === "type" ? (
              <Select
                key={name}
                label="Type *"
                required
                value={form.type || ""}
                onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))}
              >
                <option value="">Select organization type</option>
                <option value="independent">Independent School</option>
                <option value="group">School Group</option>
              </Select>
            ) : section === "organizations" && name === "planId" ? (
              <Select
                key={name}
                label="Plan *"
                required
                value={form.planId || ""}
                onChange={(event) => setForm((current) => ({ ...current, planId: event.target.value }))}
              >
                <option value="">Select an active plan</option>
                {plans.filter((plan) => plan.isActive && !plan.isSystem && !/^Legacy Unlimited/i.test(plan.name)).map((plan) => (
                  <option key={plan._id} value={plan._id}>{plan.name} · {plan.trialDays > 0 ? `${plan.trialDays}-day trial` : plan.billingCycle}</option>
                ))}
              </Select>
            ) : section === "invoices" && name === "organizationId" ? (
              <div key={name} className="premium-field block">
                <span className="premium-field-label mb-1.5 block">Organization *</span>
                <SingleSelect
                  options={invoiceOrganizations.map((organization) => ({
                    value: organization._id,
                    label: `${organization.name} · ${organization.slug}`,
                  }))}
                  value={form.organizationId || null}
                  placeholder="Search organizations..."
                  onChange={(organizationId) => {
                    const organization = invoiceOrganizations.find((item) => String(item._id) === String(organizationId));
                    const plan = organization?.subscription?.planId;
                    setForm((current) => ({
                      ...current,
                      organizationId: organizationId || "",
                      subscriptionId: organization?.subscription?._id || "",
                      billingName: organization?.contactName || organization?.name || "",
                      billingEmail: organization?.contactEmail || "",
                      billingPhone: organization?.contactPhone || "",
                      billingAddress: organization?.billingAddress || "",
                      items: [{
                        description: plan ? `${plan.name} subscription · ${plan.billingCycle}` : "",
                        quantity: 1,
                        unitPrice: plan?.price ?? "",
                      }],
                    }));
                  }}
                />
                {selectedInvoiceOrganization?.subscription?.planId && (
                  <span className="premium-field-hint mt-1.5 block">
                    Plan and billing details filled from {selectedInvoiceOrganization.subscription.planId.name}.
                  </span>
                )}
              </div>
            ) : section === "plans" && name === "billingCycle" ? (
              <Select
                key={name}
                label={`${label} *`}
                name={name}
                value={form[name] || "monthly"}
                onChange={(event) => setForm((current) => ({ ...current, [name]: event.target.value }))}
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </Select>
            ) : (
              <FieldInput
                key={name}
                label={`${label}${["contactName", "contactPhone", "description", "platformLogoUrl", "paymentBankDetails", "paymentUpiId", "paymentContact", "billingEmail", "billingPhone", "billingAddress"].includes(name) ? "" : " *"}`}
                name={name}
                required={!["contactName", "contactPhone", "description", "platformLogoUrl", "paymentBankDetails", "paymentUpiId", "paymentContact", "billingEmail", "billingPhone", "billingAddress"].includes(name)}
                type={explicitType || (
                  name.toLowerCase().includes("email")
                    ? "email"
                    : name.toLowerCase().includes("password")
                      ? "password"
                      : name.toLowerCase().includes("date") || name === "issuedAt"
                        ? "date"
                        : ["price", "trialDays", "unitPrice", "gstPercent"].includes(name)
                          ? "number"
                          : "text"
                )}
                value={form[name] || ""}
                onChange={(event) => setForm((current) => ({ ...current, [name]: event.target.value }))}
              />
            )
          );
          })}
          {section === "users" && (
            <Select
              label="Platform role *"
              required
              value={form.role || ""}
              onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))}
            >
              <option value="">Select a platform role</option>
              {platformRoles.map((platformRole) => (
                <option key={platformRole.role} value={platformRole.role}>{platformRole.name}</option>
              ))}
            </Select>
          )}
          {section === "users" && !platformRoles.length && (
            <div className="flex items-center justify-between gap-3 text-sm text-muted">
              <span>{platformRolesError || "No platform roles are available yet."}</span>
              <SecondaryButton type="button" disabled={syncingRoles} onClick={syncRoles}>
                {syncingRoles ? "Syncing…" : "Sync roles"}
              </SecondaryButton>
            </div>
          )}
          {section === "invoices" && (
            <fieldset className="space-y-3 md:col-span-2">
              <div className="flex items-center justify-between gap-3">
                <legend className="text-sm font-semibold">Invoice items</legend>
                <SecondaryButton
                  type="button"
                  icon={<FiPlus aria-hidden="true" />}
                  onClick={() => setForm((current) => ({
                    ...current,
                    items: [...(current.items || []), { description: "", quantity: 1, unitPrice: "" }],
                  }))}
                >
                  Add item
                </SecondaryButton>
              </div>
              {(form.items || []).map((item, index) => (
                <div key={`invoice-item-${index}`} className="grid items-end gap-3 rounded-card border border-[var(--color-border)] p-3 sm:grid-cols-[minmax(0,1fr)_8rem_10rem_auto]">
                  <Input
                    label={`Description ${index + 1} *`}
                    required
                    maxLength={200}
                    value={item.description}
                    onChange={(event) => setForm((current) => ({
                      ...current,
                      items: current.items.map((currentItem, itemIndex) => itemIndex === index
                        ? { ...currentItem, description: event.target.value }
                        : currentItem),
                    }))}
                  />
                  <Input
                    label="Quantity *"
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={item.quantity}
                    onChange={(event) => setForm((current) => ({
                      ...current,
                      items: current.items.map((currentItem, itemIndex) => itemIndex === index
                        ? { ...currentItem, quantity: event.target.value }
                        : currentItem),
                    }))}
                  />
                  <Input
                    label="Unit price *"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    hint="Price of one unit, for example one month of the plan."
                    value={item.unitPrice}
                    onChange={(event) => setForm((current) => ({
                      ...current,
                      items: current.items.map((currentItem, itemIndex) => itemIndex === index
                        ? { ...currentItem, unitPrice: event.target.value }
                        : currentItem),
                    }))}
                  />
                  <IconButton
                    icon={<FiTrash2 aria-hidden="true" />}
                    aria-label={`Remove invoice item ${index + 1}`}
                    variant="danger"
                    disabled={form.items.length <= 1}
                    onClick={() => setForm((current) => ({
                      ...current,
                      items: current.items.filter((_, itemIndex) => itemIndex !== index),
                    }))}
                  />
                </div>
              ))}
              <div className="flex flex-wrap justify-end gap-x-6 gap-y-2 border-t border-[var(--color-border)] pt-3 text-sm">
                <span className="text-muted">Subtotal: {new Intl.NumberFormat("en-IN", { style: "currency", currency: invoiceCurrency }).format(invoiceSubtotal)}</span>
                <span className="text-muted">GST ({Number(form.gstPercent) || 0}%): {new Intl.NumberFormat("en-IN", { style: "currency", currency: invoiceCurrency }).format(invoiceGstAmount)}</span>
                <strong className="text-[var(--color-text)]">Total: {formattedInvoiceTotal}</strong>
              </div>
            </fieldset>
          )}
          {(section === "organizations" || section === "branches") && editingRow && (
            <Select
              label="Status"
              value={form.status || "active"}
              onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}
            >
              {(section === "organizations" ? ["active", "suspended"] : ["active", "suspended", "inactive"]).map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </Select>
          )}
          {section === "organizations" && editingRow && (
            <Select
              label="Organization type"
              value={form.type || "independent"}
              onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))}
            >
              <option value="group">Group</option>
              <option value="independent">Independent</option>
            </Select>
          )}
          {section === "users" && editingRow && (
            <>
              <Select label="Status" value={form.status || "active"} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </>
          )}
          {section === "plans" && (
            <>
              <Select
                label="Billing cycle *"
                required
                value={form.billingCycle || "monthly"}
                onChange={(event) => setForm((current) => ({ ...current, billingCycle: event.target.value }))}
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </Select>
              <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
                <input type="checkbox" checked={Boolean(form.isUnlimited)} onChange={(event) => setForm((current) => ({ ...current, isUnlimited: event.target.checked }))} />
                Unlimited plan
              </label>
              {editingRow && (
                <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
                  <input type="checkbox" checked={Boolean(form.isActive)} onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))} />
                  Plan is active
                </label>
              )}
              <fieldset className="md:col-span-2">
                <legend className="mb-2 text-sm font-semibold">Included modules</legend>
                <div className="grid max-h-52 gap-2 overflow-y-auto sm:grid-cols-2">
                  {catalogModules.map((module) => (
                    <label key={module.key} className="flex items-center gap-2 text-sm text-muted">
                      <input
                        type="checkbox"
                        disabled={module.comingSoon || module.status === "coming_soon"}
                        checked={(form.includedModules || []).includes(module.key)}
                        onChange={(event) => setForm((current) => ({
                          ...current,
                          includedModules: event.target.checked
                            ? [...(current.includedModules || []), module.key]
                            : (current.includedModules || []).filter((key) => key !== module.key),
                        }))}
                      />
                      {module.name}{module.comingSoon || module.status === "coming_soon" ? " · Coming soon" : ""}
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          {section === "plans" && !editingRow && (
            <>
              <Input label="Branch limit *" name="branchLimit" type="number" required min="1" value={form.branchLimit || "1"} onChange={(event) => setForm((current) => ({ ...current, branchLimit: event.target.value }))} />
              <Input label="Student limit *" name="studentLimit" type="number" required min="1" value={form.studentLimit || "500"} onChange={(event) => setForm((current) => ({ ...current, studentLimit: event.target.value }))} />
              <Input label="Teacher limit *" name="teacherLimit" type="number" required min="1" value={form.teacherLimit || "50"} onChange={(event) => setForm((current) => ({ ...current, teacherLimit: event.target.value }))} />
              <Input label="Storage (GB) *" name="storageLimit" type="number" required min="1" value={form.storageLimit || "5"} onChange={(event) => setForm((current) => ({ ...current, storageLimit: event.target.value }))} />
              <Input label="Backup retention *" name="backupLimit" type="number" required min="1" value={form.backupLimit || "7"} onChange={(event) => setForm((current) => ({ ...current, backupLimit: event.target.value }))} />
            </>
          )}
          {section === "plans" && (
            <>
              <Input label="Monthly SMS quota" name="monthlySmsLimit" type="number" min="0" value={form.monthlySmsLimit ?? 1000} onChange={(event) => setForm((current) => ({ ...current, monthlySmsLimit: event.target.value }))} />
              <Input label="Monthly WhatsApp quota" name="monthlyWhatsappLimit" type="number" min="0" value={form.monthlyWhatsappLimit ?? 1000} onChange={(event) => setForm((current) => ({ ...current, monthlyWhatsappLimit: event.target.value }))} />
            </>
          )}
          {section === "settings" && (
            <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
              <input
                type="checkbox"
                checked={Boolean(form.maintenanceMode)}
                onChange={(event) => setForm((current) => ({ ...current, maintenanceMode: event.target.checked }))}
              />
              Enable platform maintenance mode
            </label>
          )}
        </FormDialog>
      )}
      </>
      )}
    <FormDialog
      visible={Boolean(detailRow)}
      onHide={() => setDetailRow(null)}
      title={detailRow?.name || detailRow?.invoiceNumber || detailRow?.subject || detailRow?.organizationId?.name || "Record details"}
      subtitle="Read-only record details"
      onSubmit={() => true}
      submitLabel="Done"
      footer={({ close }) => <div className="flex justify-end"><SecondaryButton onClick={close}>Done</SecondaryButton></div>}
    >
      {detailRow && Object.entries(detailRow)
        .filter(([key]) => !["_id", "__v", "password", "messages"].includes(key))
        .map(([key]) => (
          <div key={key} className="min-w-0">
            <p className="text-xs font-medium uppercase text-muted">{key.replace(/([A-Z])/g, " $1")}</p>
            <p className="mt-1 break-words text-sm text-[var(--color-text)]">{fieldValue(detailRow, key)}</p>
          </div>
        ))}
    </FormDialog>
    <FormDialog
      visible={Boolean(actionDialog)}
      onHide={() => setActionDialog(null)}
      title={actionDialog?.action === "change_plan"
        ? "Change subscription plan"
        : actionDialog?.action === "set_extra_branches"
          ? `Extra branches · ${actionDialog.row.organizationId?.name || "organization"}`
        : actionDialog?.action === "record_payment"
          ? "Record payment"
          : actionDialog?.action === "approve_plan_request" || actionDialog?.action === "reject_plan_request"
            ? `${actionDialog.action === "approve_plan_request" ? "Approve" : "Reject"} plan-change request`
            : "Extend trial"}
      onSubmit={submitSubscriptionAction}
      saving={saving}
      submitLabel={actionDialog?.action === "change_plan"
        ? "Change plan"
        : actionDialog?.action === "set_extra_branches"
          ? "Save branch limit"
        : actionDialog?.action === "record_payment"
          ? "Record payment"
          : actionDialog?.action === "approve_plan_request"
            ? "Approve request"
            : actionDialog?.action === "reject_plan_request"
              ? "Reject request"
              : "Extend trial"}
    >
      {actionDialog?.action === "change_plan" ? (
        <Select label="Plan *" required value={actionForm.planId || ""} onChange={(event) => setActionForm((current) => ({ ...current, planId: event.target.value }))}>
          <option value="">Select a plan</option>
          {plans.filter((plan) => plan.isActive && !plan.isSystem && !/^Legacy Unlimited/i.test(plan.name)).map((plan) => <option key={plan._id} value={plan._id}>{plan.name} · {plan.billingCycle}</option>)}
        </Select>
      ) : actionDialog?.action === "set_extra_branches" ? (
        <>
          <p className="text-sm text-muted md:col-span-2">
            These additional active branches are added to the organization’s plan limit. Every change is recorded in the audit log.
          </p>
          <Input
            label="Extra branches *"
            type="number"
            min="0"
            max="10000"
            step="1"
            required
            value={actionForm.extraBranches || "0"}
            onChange={(event) => setActionForm((current) => ({ ...current, extraBranches: event.target.value }))}
          />
        </>
      ) : actionDialog?.action === "record_payment" ? (
        <>
          <Input label="Amount *" type="number" min="0.01" step="0.01" required value={actionForm.amount || ""} onChange={(event) => setActionForm((current) => ({ ...current, amount: event.target.value }))} />
          <Select label="Payment mode *" required value={actionForm.paymentMethod || ""} onChange={(event) => setActionForm((current) => ({ ...current, paymentMethod: event.target.value }))}>
            <option value="bank_transfer">Bank transfer</option>
            <option value="upi">UPI</option>
            <option value="cash">Cash</option>
            <option value="cheque">Cheque</option>
            <option value="other">Other</option>
          </Select>
          <Input label="Reference" maxLength={160} value={actionForm.paymentReference || ""} onChange={(event) => setActionForm((current) => ({ ...current, paymentReference: event.target.value }))} />
          <Input label="Payment date *" type="date" required value={actionForm.paidAt || ""} onChange={(event) => setActionForm((current) => ({ ...current, paidAt: event.target.value }))} />
        </>
      ) : ["approve_plan_request", "reject_plan_request"].includes(actionDialog?.action) ? (
        <>
          <div className="md:col-span-2 rounded-card border border-[var(--color-border)] bg-[var(--color-app-bg)] p-3 text-sm text-[var(--color-text)]">
            <p><strong>Requested plan:</strong> {actionDialog.row.planChangeRequest?.requestedPlanId?.name || "—"}</p>
            {actionDialog.row.planChangeRequest?.preferredStartDate && <p><strong>Preferred start:</strong> <DateCell value={actionDialog.row.planChangeRequest.preferredStartDate} /></p>}
            {actionDialog.row.planChangeRequest?.note && <p className="mt-2 whitespace-pre-wrap">{actionDialog.row.planChangeRequest.note}</p>}
          </div>
          <label className="grid gap-1.5 text-sm font-medium md:col-span-2">
            {actionDialog.action === "reject_plan_request" ? "Rejection reason *" : "Decision note"}
            <textarea required={actionDialog.action === "reject_plan_request"} maxLength={2000} rows={3} value={actionForm.decisionNote || ""} onChange={(event) => setActionForm((current) => ({ ...current, decisionNote: event.target.value }))} className="rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-[var(--color-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]" />
          </label>
        </>
      ) : (
        <Input label="Additional trial days *" type="number" min="1" max="365" required value={actionForm.days || ""} onChange={(event) => setActionForm((current) => ({ ...current, days: event.target.value }))} />
      )}
    </FormDialog>
    <FormDialog
      visible={Boolean(ticketDetail) || ticketLoading}
      onHide={() => { setTicketDetail(null); setTicketReply(""); }}
      title={ticketDetail?.subject || "Loading ticket…"}
      subtitle={ticketDetail && <span className="inline-flex items-center gap-2">Organization: {ticketDetail.organizationId?.name || "—"}</span>}
      onSubmit={saveTicket}
      saving={saving}
      submitLabel="Save ticket"
      size="lg"
    >
      {ticketLoading && <p className="text-sm text-muted">Loading conversation…</p>}
      {ticketDetail && (
        <>
          <Select label="Status" value={actionForm.status || ticketDetail.status} onChange={(event) => setActionForm((current) => ({ ...current, status: event.target.value }))}>
            {["open", "in_progress", "resolved", "closed"].map((status) => <option key={status} value={status}>{status.replace("_", " ")}</option>)}
          </Select>
          <Select label="Priority" value={actionForm.priority || ticketDetail.priority} onChange={(event) => setActionForm((current) => ({ ...current, priority: event.target.value }))}>
            {["low", "normal", "high", "urgent"].map((priority) => <option key={priority} value={priority}>{priority}</option>)}
          </Select>
          <Select label="Assigned to" value={actionForm.assignedTo || ""} onChange={(event) => setActionForm((current) => ({ ...current, assignedTo: event.target.value }))}>
            <option value="">Unassigned</option>
            {(ticketDetail.assignees || []).map((assignee) => <option key={assignee._id} value={assignee._id}>{assignee.name} · {assignee.email}</option>)}
          </Select>
          <div className="md:col-span-2 max-h-[35vh] space-y-3 overflow-y-auto rounded-card border border-[var(--color-border)] p-3">
            {(ticketDetail.messages || []).map((message) => (
              <article key={message._id || `${message.authorId}-${message.createdAt}`} className="rounded-[var(--radius-control)] bg-[var(--color-app-bg)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[var(--color-text)]">{message.authorName}</p>
                  <DateCell value={message.createdAt} />
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--color-text)]">{message.body}</p>
              </article>
            ))}
          </div>
          <label className="grid gap-1.5 text-sm font-medium md:col-span-2">
            Reply
            <textarea rows={4} maxLength={10000} value={ticketReply} onChange={(event) => setTicketReply(event.target.value)} className="rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-[var(--color-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]" />
          </label>
        </>
      )}
    </FormDialog>
    <ConfirmPopup
      visible={Boolean(confirmAction)}
      onHide={() => { setConfirmAction(null); setDeleteName(""); }}
      header={confirmAction?.kind.includes("delete") ? "Delete record?" : "Confirm action"}
      message={confirmAction?.kind === "organization-delete" ? (
        <div className="space-y-3">
          <p>Type <strong>{confirmAction.row.name}</strong> to soft-delete this organization. Its data will be retained.</p>
          <EntityNameInput label="Organization name" value={deleteName} onChange={(event) => setDeleteName(event.target.value)} />
        </div>
      ) : confirmAction?.kind === "branch-delete" ? (
        `Delete branch "${confirmAction.row.name}"? This is blocked while the branch contains school data.`
      ) : confirmAction?.kind === "plan-delete" ? (
        `Delete plan "${confirmAction.row.name}"? A plan with subscriptions cannot be deleted; deactivate it instead.`
      ) : confirmAction?.kind === "invoice-void" ? (
        `Void invoice ${confirmAction.row.invoiceNumber}? Paid invoices cannot be voided.`
      ) : confirmAction?.kind === "invoice-paid" ? (
        `Record a manual payment for invoice ${confirmAction.row.invoiceNumber}?`
      ) : confirmAction?.kind === "subscription-renew" ? (
        "Renew this subscription for another billing cycle?"
      ) : confirmAction?.kind === "subscription-suspend" ? (
        "Suspend this subscription? The organization will lose access."
      ) : confirmAction?.kind === "subscription-cancel" ? (
        "Cancel this subscription?"
      ) : confirmAction?.kind === "ticket-close" ? (
        "Close this support ticket?"
      ) : confirmAction?.kind === "branch-status" ? (
        `${confirmAction.row.status === "active" ? "Suspend" : "Activate"} branch "${confirmAction.row.name}"?`
      ) : confirmAction?.kind === "plan-status" ? (
        `${confirmAction.row.isActive ? "Deactivate" : "Activate"} plan "${confirmAction.row.name}"?`
      ) : confirmAction?.kind === "user-status" ? (
        `${confirmAction.row.status === "active" ? "Deactivate" : "Activate"} platform user ${confirmAction.row.email}?`
      ) : confirmAction?.kind === "organization-status" ? (
        `${confirmAction.row.status === "active" ? "Suspend" : "Activate"} organization "${confirmAction.row.name}"?`
      ) : "Continue with this action?"}
      acceptLabel={confirmAction?.kind.includes("delete") ? "Delete" : confirmAction?.kind === "invoice-void" ? "Void invoice" : "Confirm"}
      accept={runConfirmedAction}
      acceptDisabled={confirmAction?.kind === "organization-delete" && deleteName.trim() !== confirmAction.row.name}
    />
    </section>
  );
}
