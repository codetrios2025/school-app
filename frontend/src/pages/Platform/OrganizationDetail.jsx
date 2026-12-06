import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import API from "../../services/api";
import PageHeader from "../../components/UI/PageHeader";
import PremiumDataTable from "../../components/UI/PremiumDataTable";
import StatCard from "../../components/UI/StatCard";
import Tabs from "../../components/UI/Tabs";
import SecondaryButton from "../../components/UI/SecondaryButton";
import { DateCell, StatusBadge } from "../../components/UI/tableTemplates";
import { FiBookOpen, FiUsers, FiUser, FiGitBranch } from "react-icons/fi";

const roleColumns = [
  { field: "name", header: "Role" },
  { field: "description", header: "Description" },
  {
    field: "permissions",
    header: "Permissions",
    sortable: false,
    body: (role) => (
      <div className="flex max-w-[36rem] flex-wrap gap-1.5">
        {(role.permissions || []).map(({ module, action }) => (
          <span key={`${module}:${action}`} className="rounded-full bg-[var(--color-app-bg)] px-2 py-1 text-xs text-muted">
            {module}: {action}
          </span>
        ))}
        {!role.permissions?.length && <span className="text-muted">No permissions assigned</span>}
      </div>
    ),
  },
  {
    field: "isSystem",
    header: "Type",
    body: (role) => <StatusBadge status={role.isSystem ? "System" : "Custom"} />,
  },
];

export default function OrganizationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [organization, setOrganization] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    API.get(`/platform/organizations/${id}`)
      .then(({ data }) => {
        if (active) setOrganization(data.data);
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.response?.data?.message || "Unable to load organization");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [id, retryCount]);

  const branchColumns = useMemo(() => [
    { field: "name", header: "Branch" },
    { field: "slug", header: "Slug" },
    { field: "status", header: "Status", body: (branch) => <StatusBadge status={branch.status} /> },
    { field: "isMain", header: "Campus type", body: (branch) => branch.isMain ? "Main campus" : "Branch" },
    { field: "createdAt", header: "Created", body: (branch) => <DateCell value={branch.createdAt} /> },
  ], []);

  const stats = [
    { label: "Branches", value: organization?.usage?.branches ?? 0, icon: <FiGitBranch /> },
    { label: "Students", value: organization?.usage?.students ?? 0, icon: <FiUsers /> },
    { label: "Teachers", value: organization?.usage?.teachers ?? 0, icon: <FiUser /> },
  ];

  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={organization?.name || (loading ? "Organization details" : "Organization")}
        subtitle={organization?.slug || "Review organization information and access roles."}
        breadcrumbs={[
          { label: "Platform", to: "/platform/dashboard" },
          { label: "Organizations", to: "/platform/organizations" },
          organization?.name || "Details",
        ]}
        actions={<SecondaryButton onClick={() => navigate("/platform/organizations")}>Back to organizations</SecondaryButton>}
      />
      {error ? (
        <div className="rounded-card border border-danger/30 bg-danger/5 p-4 text-sm text-danger" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="mt-2 font-semibold underline"
            onClick={() => {
              setLoading(true);
              setError("");
              setRetryCount((count) => count + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {stats.map((stat) => (
              <StatCard key={stat.label} label={stat.label} value={loading ? "—" : stat.value} icon={stat.icon} loading={loading} />
            ))}
          </div>
          <Tabs
            value={activeTab}
            onChange={setActiveTab}
            tabs={[
              { value: "overview", label: "Overview" },
              { value: "branches", label: "Branches" },
              { value: "subscription", label: "Subscription" },
              { value: "roles", label: "Roles" },
            ]}
          />
          {activeTab === "roles" && (
            <PremiumDataTable
              title="Organization roles"
              subtitle="Read-only role definitions for this organization."
              columns={roleColumns}
              data={organization?.roles || []}
              loading={loading}
              hideExport
              emptyTitle="No roles configured"
              emptyMessage="This organization does not have any role definitions yet."
            />
          )}
          {activeTab === "branches" && (
            <PremiumDataTable
              title="Organization branches"
              subtitle="Branches belonging to this organization."
              columns={branchColumns}
              data={organization?.branches || []}
              loading={loading}
              hideExport
              emptyTitle="No branches found"
              emptyMessage="Branches for this organization will appear here."
            />
          )}
          {activeTab === "overview" && (
            <section className="grid gap-4 lg:grid-cols-2">
              <article className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-5">
                <h2 className="font-semibold text-[var(--color-text)]">Organization overview</h2>
                <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div><dt className="text-xs font-medium uppercase text-muted">Type</dt><dd className="mt-1 text-sm text-[var(--color-text)]">{organization?.type === "group" ? "Group" : "Independent"}</dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">Status</dt><dd className="mt-1"><StatusBadge status={organization?.status} /></dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">Contact</dt><dd className="mt-1 text-sm text-[var(--color-text)]">{organization?.contactName || "—"}</dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">Contact email</dt><dd className="mt-1 break-all text-sm text-[var(--color-text)]">{organization?.contactEmail || "—"}</dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">Created</dt><dd className="mt-1 text-sm text-[var(--color-text)]"><DateCell value={organization?.createdAt} /></dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">Users</dt><dd className="mt-1 text-sm text-[var(--color-text)]">{organization?.usage?.users ?? 0}</dd></div>
                </dl>
              </article>
              <article className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-5">
                <div className="flex items-center gap-2">
                  <FiBookOpen aria-hidden="true" className="text-[var(--color-accent)]" />
                  <h2 className="font-semibold text-[var(--color-text)]">Subscription</h2>
                </div>
                {organization?.subscription ? (
                  <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div><dt className="text-xs font-medium uppercase text-muted">Plan</dt><dd className="mt-1 text-sm text-[var(--color-text)]">{organization.subscription.planId?.name || "—"}</dd></div>
                    <div><dt className="text-xs font-medium uppercase text-muted">Status</dt><dd className="mt-1"><StatusBadge status={organization.subscription.status} /></dd></div>
                    <div><dt className="text-xs font-medium uppercase text-muted">Starts</dt><dd className="mt-1 text-sm text-[var(--color-text)]"><DateCell value={organization.subscription.startDate} /></dd></div>
                    <div><dt className="text-xs font-medium uppercase text-muted">Ends</dt><dd className="mt-1 text-sm text-[var(--color-text)]"><DateCell value={organization.subscription.endDate} /></dd></div>
                  </dl>
                ) : <p className="mt-4 text-sm text-muted">No subscription is associated with this organization.</p>}
              </article>
            </section>
          )}
          {activeTab === "subscription" && (
            <section className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-5">
              <h2 className="font-semibold text-[var(--color-text)]">Subscription details</h2>
              {organization?.subscription ? (
                <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div><dt className="text-xs font-medium uppercase text-muted">Plan</dt><dd className="mt-1 text-sm">{organization.subscription.planId?.name || "—"}</dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">Status</dt><dd className="mt-1"><StatusBadge status={organization.subscription.status} /></dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">Billing cycle</dt><dd className="mt-1 text-sm">{organization.subscription.planId?.billingCycle || "—"}</dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">Price</dt><dd className="mt-1 text-sm">{organization.subscription.planId?.price ?? "—"}</dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">Start date</dt><dd className="mt-1 text-sm"><DateCell value={organization.subscription.startDate} /></dd></div>
                  <div><dt className="text-xs font-medium uppercase text-muted">End date</dt><dd className="mt-1 text-sm"><DateCell value={organization.subscription.endDate} /></dd></div>
                </dl>
              ) : <p className="mt-2 text-sm text-muted">No subscription is associated with this organization.</p>}
            </section>
          )}
        </>
      )}
    </section>
  );
}
