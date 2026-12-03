import { useCallback, useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { jsPDF } from "jspdf";
import {
  FiArrowRight,
  FiDownload,
  FiEdit2,
  FiEye,
  FiGitBranch,
  FiLifeBuoy,
  FiUsers,
} from "react-icons/fi";
import API from "../services/api";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import StatCard from "../components/UI/StatCard";
import FormDialog from "../components/UI/FormDialog";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import IconButton from "../components/UI/IconButton";
import Input from "../components/UI/Input";
import Select from "../components/UI/Select";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import { CurrencyCell, DateCell, PersonCell, StatusBadge } from "../components/UI/tableTemplates";
import { loginSuccess } from "../features/auth/authSlice";
import { usePermission } from "../features/auth/permissions";
import { notify } from "../utils/toast.jsx";

const emptyBranchForm = () => ({
  name: "",
  slug: "",
  address: "",
  phone: "",
  email: "",
  adminName: "",
  adminEmail: "",
  adminPassword: "",
});

const emptyTicketForm = () => ({
  subject: "",
  category: "General",
  priority: "normal",
  body: "",
});

function UsageBar({ label, used = 0, limit, unit = "" }) {
  const unlimited = limit == null || limit <= 0;
  const percentage = unlimited ? 0 : Math.min(100, (Number(used) / Number(limit)) * 100);
  const value = Number(used) || 0;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium text-[var(--color-text)]">{label}</span>
        <span className="text-muted">
          {unit === "GB" ? `${value.toFixed(3)} GB` : value.toLocaleString()}
          {" / "}
          {unlimited ? "Unlimited" : `${Number(limit).toLocaleString()}${unit ? ` ${unit}` : ""}`}
        </span>
      </div>
      <div
        className="h-2.5 overflow-hidden rounded-full bg-[var(--color-app-bg)]"
        role="progressbar"
        aria-label={`${label} usage`}
        aria-valuemin={0}
        aria-valuemax={unlimited ? undefined : 100}
        aria-valuenow={unlimited ? undefined : Math.round(percentage)}
        aria-valuetext={unlimited ? `${value} used; unlimited limit` : `${Math.round(percentage)} percent used`}
      >
        <div
          className="h-full rounded-full bg-[var(--color-primary)] transition-[width]"
          style={{ width: unlimited ? "0%" : `${percentage}%` }}
        />
      </div>
    </div>
  );
}

function SectionCard({ title, children, className = "" }) {
  return (
    <section className={`rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-card sm:p-5 ${className}`}>
      {title && <h2 className="mb-4 font-semibold text-[var(--color-text)]">{title}</h2>}
      {children}
    </section>
  );
}

export default function TenantAdminPage({ page }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const [rows, setRows] = useState([]);
  const [subscription, setSubscription] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [branchDialogOpen, setBranchDialogOpen] = useState(false);
  const [branchSaving, setBranchSaving] = useState(false);
  const [editingBranch, setEditingBranch] = useState(null);
  const [branchForm, setBranchForm] = useState(emptyBranchForm);
  const [branchCredentials, setBranchCredentials] = useState(null);
  const [ticketDialogOpen, setTicketDialogOpen] = useState(false);
  const [ticketSaving, setTicketSaving] = useState(false);
  const [ticketForm, setTicketForm] = useState(emptyTicketForm);
  const [ticket, setTicket] = useState(null);
  const [ticketReply, setTicketReply] = useState("");
  const [ticketLoading, setTicketLoading] = useState(false);
  const [ticketCloseTarget, setTicketCloseTarget] = useState(null);
  const canCreateBranch = usePermission("branch", "create");
  const canEditBranch = usePermission("branch", "edit");
  const canCreateSupport = usePermission("support", "create");
  const canEditSupport = usePermission("support", "edit");
  const currentBranchId = String(user?.branchId || "");

  const fetchData = useCallback(async () => {
    if (page === "subscription") {
      const response = await API.get("/subscriptions/mine");
      return { subscription: response.data.data };
    }
    if (page === "branches") {
      const [branchResponse, subscriptionResponse] = await Promise.all([
        API.get("/branches/mine"),
        API.get("/subscriptions/mine"),
      ]);
      return {
        rows: branchResponse.data.data || [],
        subscription: subscriptionResponse.data.data,
      };
    }
    const response = await API.get("/support");
    return { rows: response.data.data || [] };
  }, [page]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchData();
      if (data.rows) setRows(data.rows);
      if (data.subscription) setSubscription(data.subscription);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load this page");
    } finally {
      setLoading(false);
    }
  }, [fetchData]);

  useEffect(() => {
    let active = true;
    fetchData()
      .then((data) => {
        if (!active) return;
        if (data.rows) setRows(data.rows);
        if (data.subscription) setSubscription(data.subscription);
        setError("");
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || "Unable to load this page");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [fetchData]);

  const openNewBranch = () => {
    setEditingBranch(null);
    setBranchForm(emptyBranchForm());
    setBranchDialogOpen(true);
  };

  const openEditBranch = (branch) => {
    setEditingBranch(branch);
    setBranchForm({
      name: branch.name || "",
      slug: branch.slug || "",
      address: branch.address || "",
      phone: branch.phone || "",
      email: branch.email || "",
      status: branch.status || "active",
      adminName: "",
      adminEmail: "",
      adminPassword: "",
    });
    setBranchDialogOpen(true);
  };

  const saveBranch = async (event) => {
    event.preventDefault();
    setBranchSaving(true);
    try {
      if (editingBranch) {
        await API.patch(`/branches/${editingBranch._id}`, {
          name: branchForm.name,
          slug: branchForm.slug,
          address: branchForm.address,
          phone: branchForm.phone,
          email: branchForm.email,
          status: branchForm.status,
        });
      } else {
        const response = await API.post("/branches", branchForm);
        setBranchCredentials(response.data.data.firstAdmin || null);
      }
      setBranchDialogOpen(false);
      notify.success(editingBranch ? "Branch updated" : "Branch created");
      await load();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to save branch");
      return false;
    } finally {
      setBranchSaving(false);
    }
  };

  const switchBranch = useCallback(async (branch) => {
    if (String(branch._id) === currentBranchId) return;
    try {
      const response = await API.post("/auth/switch-branch", { branchId: branch._id });
      dispatch(loginSuccess(response.data));
      notify.success(`Switched to ${branch.name}`);
      window.setTimeout(() => window.location.reload(), 250);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to switch branches");
    }
  }, [currentBranchId, dispatch]);

  const createTicket = async (event) => {
    event.preventDefault();
    setTicketSaving(true);
    try {
      await API.post("/support", ticketForm);
      setTicketDialogOpen(false);
      setTicketForm(emptyTicketForm());
      notify.success("Support ticket created");
      if (page === "support") await load();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to create support ticket");
      return false;
    } finally {
      setTicketSaving(false);
    }
    return true;
  };

  const openTicket = async (row) => {
    setTicketLoading(true);
    setTicket(null);
    setTicketReply("");
    try {
      const response = await API.get(`/support/${row._id}`);
      setTicket(response.data.data);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to load ticket details");
    } finally {
      setTicketLoading(false);
    }
  };

  const sendTicketReply = async () => {
    if (!ticket || !ticketReply.trim()) return false;
    setTicketSaving(true);
    try {
      const response = await API.post(`/support/${ticket._id}/replies`, { body: ticketReply });
      setTicket(response.data.data);
      setTicketReply("");
      notify.success("Reply sent");
      await load();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to send reply");
      return false;
    } finally {
      setTicketSaving(false);
    }
  };

  const closeTicket = async () => {
    if (!ticketCloseTarget) return;
    try {
      const response = await API.patch(`/support/${ticketCloseTarget._id}`, { status: "closed" });
      setTicket(response.data.data);
      setTicketCloseTarget(null);
      notify.success("Ticket closed");
      await load();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to close ticket");
    }
  };

  const downloadInvoicePdf = useCallback((invoice) => {
    const document = new jsPDF();
    const currency = subscription?.planId?.currency || "INR";
    const formatCurrency = (value) => new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(Number(value) || 0);
    document.setFontSize(18);
    document.text(invoice.invoiceNumber || "Invoice", 18, 22);
    document.setFontSize(11);
    document.text(`Issued: ${new Date(invoice.issuedAt).toLocaleDateString()}`, 18, 34);
    document.text(`Due: ${new Date(invoice.dueDate).toLocaleDateString()}`, 18, 42);
    let y = 58;
    for (const item of invoice.items || []) {
      if (y > 260) {
        document.addPage();
        y = 20;
      }
      document.text(`${item.description}  x ${item.quantity}`, 18, y);
      document.text(formatCurrency(item.amount), 185, y, { align: "right" });
      y += 9;
    }
    y += 8;
    document.text(`Subtotal: ${formatCurrency(invoice.subtotal)}`, 18, y);
    document.text(`GST (${invoice.gstPercent}%): ${formatCurrency(invoice.gstAmount)}`, 18, y + 9);
    document.setFontSize(13);
    document.text(`Total: ${formatCurrency(invoice.total)}`, 18, y + 22);
    document.save(`${invoice.invoiceNumber || "invoice"}.pdf`);
  }, [subscription]);

  const branchColumns = useMemo(() => [
    {
      field: "name",
      header: "Branch",
      body: (branch) => <PersonCell name={branch.name} subtext={branch.slug || "No branch code"} />,
      style: { minWidth: "14rem" },
    },
    {
      header: "Branch admin",
      body: (branch) => branch.admin
        ? <PersonCell name={branch.admin.name} subtext={branch.admin.email} />
        : <span className="text-muted">Not assigned</span>,
      style: { minWidth: "15rem" },
    },
    {
      field: "studentCount",
      header: "Students",
      body: (branch) => Number(branch.studentCount || 0).toLocaleString(),
    },
    { field: "status", header: "Status", body: (branch) => <StatusBadge status={branch.status} /> },
    {
      header: "Actions",
      sortable: false,
      body: (branch) => (
        <div className="premium-row-actions">
          <IconButton
            icon={<FiEye aria-hidden="true" />}
            aria-label={`View ${branch.name}`}
            size="sm"
            onClick={() => navigate(`/branches/${branch._id}`)}
          />
          {canEditBranch && (
            <IconButton
              icon={<FiEdit2 aria-hidden="true" />}
              aria-label={`Edit ${branch.name}`}
              variant="primary"
              size="sm"
              onClick={() => openEditBranch(branch)}
            />
          )}
          {canEditBranch && (
            <IconButton
              icon={<FiUsers aria-hidden="true" />}
              aria-label={`Manage users for ${branch.name}`}
              size="sm"
              onClick={() => navigate(`/branches/${branch._id}?tab=users`)}
            />
          )}
          <IconButton
            icon={<FiArrowRight aria-hidden="true" />}
            aria-label={
              String(branch._id) === currentBranchId
                ? `${branch.name} is active`
                : branch.status !== "active"
                  ? `${branch.name} is not active`
                  : `Switch to ${branch.name}`
            }
            size="sm"
            disabled={String(branch._id) === currentBranchId || branch.status !== "active"}
            onClick={() => switchBranch(branch)}
          />
        </div>
      ),
      style: { minWidth: "11rem" },
    },
  ], [canEditBranch, currentBranchId, navigate, switchBranch]);

  const ticketColumns = useMemo(() => [
    { field: "subject", header: "Ticket", style: { minWidth: "15rem" } },
    { field: "category", header: "Category" },
    { field: "priority", header: "Priority", body: (row) => <StatusBadge status={row.priority} /> },
    { field: "status", header: "Status", body: (row) => <StatusBadge status={row.status} /> },
    { field: "updatedAt", header: "Updated", body: (row) => <DateCell value={row.updatedAt} /> },
    {
      header: "Actions",
      sortable: false,
      body: (row) => (
        <IconButton
          icon={<FiEye aria-hidden="true" />}
          aria-label={`View ticket ${row.subject}`}
          size="sm"
          onClick={() => openTicket(row)}
        />
      ),
    },
  ], []);

  const invoiceColumns = useMemo(() => [
    { field: "invoiceNumber", header: "Invoice" },
    { field: "issuedAt", header: "Issued", body: (row) => <DateCell value={row.issuedAt} /> },
    { field: "dueDate", header: "Due", body: (row) => <DateCell value={row.dueDate} /> },
    { field: "total", header: "Total", body: (row) => <CurrencyCell value={row.total} /> },
    { field: "status", header: "Status", body: (row) => <StatusBadge status={row.status} /> },
    {
      header: "Actions",
      sortable: false,
      body: (row) => (
        <IconButton
          icon={<FiDownload aria-hidden="true" />}
          aria-label={`Download invoice ${row.invoiceNumber}`}
          size="sm"
          onClick={() => downloadInvoicePdf(row)}
        />
      ),
    },
  ], [downloadInvoicePdf]);

  const branchCount = subscription?.usage?.branches ?? rows.length;
  const activeBranchCount = rows.filter((branch) => branch.status === "active").length;
  const branchLimit = subscription?.planId?.isUnlimited ? null : subscription?.limits?.branches;
  const plan = subscription?.planId;
  const invoices = subscription?.invoices || [];

  if (page === "subscription") {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader
          title="My Subscription"
          subtitle="Review your plan, usage, invoices, and renewal details."
          breadcrumbs={["Organization", "My Subscription"]}
          actions={canCreateSupport && (
            <PrimaryButton icon={<FiLifeBuoy aria-hidden="true" />} onClick={() => {
              setTicketForm(emptyTicketForm());
              setTicketDialogOpen(true);
            }}>
              Contact / Upgrade
            </PrimaryButton>
          )}
        />
        {error && (
          <div className="rounded-card border border-danger/30 bg-danger/5 p-4 text-sm text-danger" role="alert">
            <p>{error}</p>
            <SecondaryButton className="mt-3" onClick={load}>Retry</SecondaryButton>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard label="Current plan" value={loading ? "—" : plan?.name || "—"} icon={<FiGitBranch />} loading={loading} />
          <StatCard label="Subscription status" value={loading ? "—" : subscription?.status || "—"} loading={loading} />
          <StatCard label="Renewal date" value={loading ? "—" : subscription?.renewsAt || subscription?.endDate ? new Date(subscription.renewsAt || subscription.endDate).toLocaleDateString() : "—"} loading={loading} />
        </div>
        {subscription && (
          <>
            <SectionCard title="Plan details">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div><p className="text-xs font-medium uppercase text-muted">Plan</p><p className="mt-1 text-lg font-semibold text-[var(--color-text)]">{plan?.name || "—"}</p></div>
                <div><p className="text-xs font-medium uppercase text-muted">Price</p><p className="mt-1 font-semibold text-[var(--color-text)]"><CurrencyCell value={plan?.price} currency={plan?.currency || "INR"} className="text-left" /></p></div>
                <div><p className="text-xs font-medium uppercase text-muted">Billing cycle</p><p className="mt-1 capitalize text-[var(--color-text)]">{plan?.billingCycle || "—"}</p></div>
                <div><p className="text-xs font-medium uppercase text-muted">Status</p><div className="mt-1"><StatusBadge status={subscription.status} /></div></div>
                <div><p className="text-xs font-medium uppercase text-muted">Start date</p><p className="mt-1 text-[var(--color-text)]"><DateCell value={subscription.startDate} /></p></div>
                <div><p className="text-xs font-medium uppercase text-muted">Renewal date</p><p className="mt-1 text-[var(--color-text)]"><DateCell value={subscription.renewsAt || subscription.endDate} /></p></div>
              </div>
            </SectionCard>
            <SectionCard title="Usage and limits">
              <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
                <UsageBar label="Branches" used={subscription.usage?.branches} limit={plan?.isUnlimited ? null : subscription.limits?.branches} />
                <UsageBar label="Students" used={subscription.usage?.students} limit={plan?.isUnlimited ? null : subscription.limits?.students} />
                <UsageBar label="Teachers" used={subscription.usage?.teachers} limit={plan?.isUnlimited ? null : subscription.limits?.teachers} />
                <UsageBar label="Storage" used={subscription.usage?.storageGb} limit={plan?.isUnlimited ? null : subscription.limits?.storageGb} unit="GB" />
              </div>
            </SectionCard>
            <SectionCard title="Included modules">
              {plan?.includedModules?.length ? (
                <ul className="flex flex-wrap gap-2">
                  {plan.includedModules.map((module) => (
                    <li key={module}><StatusBadge status={module.replace(/_/g, " ")} /></li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted">No modules are listed for this plan.</p>}
            </SectionCard>
            <PremiumDataTable
              title="Invoices"
              subtitle="Download PDF copies of your organization invoices."
              columns={invoiceColumns}
              data={invoices}
              loading={loading}
              error={error}
              onRetry={load}
              emptyTitle="No invoices yet"
              emptyMessage="Invoices will appear here when they are issued."
              globalFilterFields={["invoiceNumber", "status"]}
            />
          </>
        )}
        <FormDialog
          visible={ticketDialogOpen}
          onHide={() => setTicketDialogOpen(false)}
          title="Contact the platform team"
          subtitle="Tell us what you need and the support team will follow up."
          onSubmit={createTicket}
          saving={ticketSaving}
          submitLabel="Create support ticket"
        >
          <Input label="Subject *" required maxLength={160} value={ticketForm.subject} onChange={(event) => setTicketForm((current) => ({ ...current, subject: event.target.value }))} />
          <Select label="Category *" required value={ticketForm.category} onChange={(event) => setTicketForm((current) => ({ ...current, category: event.target.value }))}>
            {["General", "Billing", "Technical", "Upgrade"].map((item) => <option key={item} value={item}>{item}</option>)}
          </Select>
          <Select label="Priority" value={ticketForm.priority} onChange={(event) => setTicketForm((current) => ({ ...current, priority: event.target.value }))}>
            {["low", "normal", "high", "urgent"].map((item) => <option key={item} value={item}>{item}</option>)}
          </Select>
          <label className="grid gap-1.5 text-sm font-medium md:col-span-2">
            Message *
            <textarea required maxLength={10000} rows={4} value={ticketForm.body} onChange={(event) => setTicketForm((current) => ({ ...current, body: event.target.value }))} className="rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-[var(--color-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]" />
          </label>
        </FormDialog>
      </section>
    );
  }

  if (page === "branches") {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader
          title="Branches"
          subtitle="Manage your campuses, branch users, and active workspace."
          breadcrumbs={["Organization", "Branches"]}
          actions={canCreateBranch && <PrimaryButton onClick={openNewBranch}>Add branch</PrimaryButton>}
        />
        {error && (
          <div className="rounded-card border border-danger/30 bg-danger/5 p-4 text-sm text-danger" role="alert">
            <p>{error}</p>
            <SecondaryButton className="mt-3" onClick={load}>Retry</SecondaryButton>
          </div>
        )}
        {branchCredentials && (
          <SectionCard title="Branch Admin credentials" className="border-warning/40">
            <p className="text-sm text-[var(--color-text)]">{branchCredentials.name} · {branchCredentials.email}</p>
            <p className="mt-2 font-mono text-sm text-[var(--color-text)]">{branchCredentials.temporaryPassword}</p>
            <p className="mt-2 text-xs text-muted">Share securely. The admin must change this password at first login.</p>
            <SecondaryButton className="mt-3" onClick={() => setBranchCredentials(null)}>Dismiss</SecondaryButton>
          </SectionCard>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard label="Total branches" value={loading ? "—" : rows.length} icon={<FiGitBranch />} loading={loading} />
          <StatCard label="Active branches" value={loading ? "—" : activeBranchCount} icon={<FiUsers />} loading={loading} />
          <StatCard label="Plan limit used" value={loading ? "—" : `${branchCount} / ${branchLimit == null ? "Unlimited" : branchLimit}`} loading={loading} />
        </div>
        <PremiumDataTable
          title="Branch directory"
          subtitle="Choose a campus to switch into it or manage its users."
          columns={branchColumns}
          data={rows}
          loading={loading}
          error={error}
          onRetry={load}
          globalFilterFields={["name", "slug", "status", "admin.email"]}
          emptyTitle="No branches found"
          emptyMessage="Add a branch to expand your organization."
        />
        <FormDialog
          visible={branchDialogOpen}
          onHide={() => setBranchDialogOpen(false)}
          title={editingBranch ? "Edit branch" : "Add branch"}
          subtitle={editingBranch ? "Update campus details." : "Create a branch and its first Branch Admin account."}
          onSubmit={saveBranch}
          saving={branchSaving}
          submitLabel={editingBranch ? "Save changes" : "Create branch"}
        >
          <Input label="Branch name *" required maxLength={120} value={branchForm.name} onChange={(event) => setBranchForm((current) => ({ ...current, name: event.target.value }))} />
          <Input label="Branch code *" required maxLength={80} value={branchForm.slug} onChange={(event) => setBranchForm((current) => ({ ...current, slug: event.target.value }))} />
          <Input label="Address" maxLength={500} value={branchForm.address} onChange={(event) => setBranchForm((current) => ({ ...current, address: event.target.value }))} />
          <Input label="Phone" value={branchForm.phone} onChange={(event) => setBranchForm((current) => ({ ...current, phone: event.target.value }))} />
          <Input label="Branch email" type="email" value={branchForm.email} onChange={(event) => setBranchForm((current) => ({ ...current, email: event.target.value }))} />
          {!editingBranch && (
            <>
              <Input label="Branch Admin name *" required value={branchForm.adminName} onChange={(event) => setBranchForm((current) => ({ ...current, adminName: event.target.value }))} />
              <Input label="Branch Admin email *" type="email" required value={branchForm.adminEmail} onChange={(event) => setBranchForm((current) => ({ ...current, adminEmail: event.target.value }))} />
              <Input label="Temporary password (optional)" type="password" minLength={8} value={branchForm.adminPassword} onChange={(event) => setBranchForm((current) => ({ ...current, adminPassword: event.target.value }))} placeholder="Leave blank to generate one" />
            </>
          )}
          {editingBranch && (
            <Select label="Status" value={branchForm.status || editingBranch.status} onChange={(event) => setBranchForm((current) => ({ ...current, status: event.target.value }))}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          )}
        </FormDialog>
      </section>
    );
  }

  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Support"
        subtitle="Raise a request and follow its conversation with the platform team."
        breadcrumbs={["Organization", "Support"]}
        actions={canCreateSupport && <PrimaryButton icon={<FiLifeBuoy aria-hidden="true" />} onClick={() => {
          setTicketForm(emptyTicketForm());
          setTicketDialogOpen(true);
        }}>Raise ticket</PrimaryButton>}
      />
      {error && (
        <div className="rounded-card border border-danger/30 bg-danger/5 p-4 text-sm text-danger" role="alert">
          <p>{error}</p>
          <SecondaryButton className="mt-3" onClick={load}>Retry</SecondaryButton>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Total tickets" value={loading ? "—" : rows.length} icon={<FiLifeBuoy />} loading={loading} />
        <StatCard label="Open" value={loading ? "—" : rows.filter((row) => ["open", "in_progress"].includes(row.status)).length} loading={loading} />
        <StatCard label="Closed" value={loading ? "—" : rows.filter((row) => ["resolved", "closed"].includes(row.status)).length} loading={loading} />
      </div>
      <PremiumDataTable
        title="Support tickets"
        subtitle="Your organization’s tickets across all branches."
        columns={ticketColumns}
        data={rows}
        loading={loading}
        error={error}
        onRetry={load}
        globalFilterFields={["subject", "category", "status", "priority"]}
        emptyTitle="No support tickets"
        emptyMessage="Raise a ticket when your organization needs help."
      />
      <FormDialog
        visible={ticketDialogOpen}
        onHide={() => setTicketDialogOpen(false)}
        title="Raise a support ticket"
        onSubmit={createTicket}
        saving={ticketSaving}
        submitLabel="Submit ticket"
      >
        <Input label="Subject *" required maxLength={160} value={ticketForm.subject} onChange={(event) => setTicketForm((current) => ({ ...current, subject: event.target.value }))} />
        <Select label="Category *" required value={ticketForm.category} onChange={(event) => setTicketForm((current) => ({ ...current, category: event.target.value }))}>
          {["General", "Billing", "Technical", "Upgrade"].map((item) => <option key={item} value={item}>{item}</option>)}
        </Select>
        <Select label="Priority" value={ticketForm.priority} onChange={(event) => setTicketForm((current) => ({ ...current, priority: event.target.value }))}>
          {["low", "normal", "high", "urgent"].map((item) => <option key={item} value={item}>{item}</option>)}
        </Select>
        <label className="grid gap-1.5 text-sm font-medium md:col-span-2">
          Message *
          <textarea required maxLength={10000} rows={4} value={ticketForm.body} onChange={(event) => setTicketForm((current) => ({ ...current, body: event.target.value }))} className="rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-[var(--color-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]" />
        </label>
      </FormDialog>
      <FormDialog
        visible={Boolean(ticket) || ticketLoading}
        onHide={() => { setTicket(null); setTicketReply(""); }}
        title={ticket?.subject || (ticketLoading ? "Loading ticket…" : "Ticket")}
        subtitle={ticket && <span className="inline-flex items-center gap-2">Status <StatusBadge status={ticket.status} /> Priority <StatusBadge status={ticket.priority} /></span>}
        onSubmit={sendTicketReply}
        saving={ticketSaving}
        submitDisabled={!ticketReply.trim() || !canEditSupport || ["closed", "resolved"].includes(ticket?.status)}
        submitLabel="Send reply"
        size="lg"
        footer={({ formId, close }) => (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              {canEditSupport && ticket?.status !== "closed" && (
                <SecondaryButton onClick={() => setTicketCloseTarget(ticket)}>Close ticket</SecondaryButton>
              )}
            </div>
            <div className="flex gap-2">
              <SecondaryButton onClick={close}>Done</SecondaryButton>
              {canEditSupport && (
                <PrimaryButton type="submit" form={formId} loading={ticketSaving} disabled={!ticketReply.trim() || ["closed", "resolved"].includes(ticket?.status)}>Send reply</PrimaryButton>
              )}
            </div>
          </div>
        )}
      >
        {ticketLoading && <p className="text-sm text-muted">Loading conversation…</p>}
        {ticket && (
          <>
            <div className="md:col-span-2 max-h-[45vh] space-y-3 overflow-y-auto rounded-card border border-[var(--color-border)] p-3">
              {(ticket.messages || []).map((message) => (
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
              <textarea rows={4} maxLength={10000} disabled={!canEditSupport || ["closed", "resolved"].includes(ticket.status)} value={ticketReply} onChange={(event) => setTicketReply(event.target.value)} className="rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] p-3 text-[var(--color-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] disabled:opacity-60" />
            </label>
          </>
        )}
      </FormDialog>
      <ConfirmPopup
        visible={Boolean(ticketCloseTarget)}
        onHide={() => setTicketCloseTarget(null)}
        header="Close this ticket?"
        message="Closing the ticket ends the conversation. You can still view its history."
        acceptLabel="Close ticket"
        accept={closeTicket}
      />
    </section>
  );
}
