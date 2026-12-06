import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import API from "../services/api";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import StatCard from "../components/UI/StatCard";
import Tabs from "../components/UI/Tabs";
import FormDialog from "../components/UI/FormDialog";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import Select from "../components/UI/Select";
import { DateCell, StatusBadge } from "../components/UI/tableTemplates";
import { notify } from "../utils/toast.jsx";
import { FiBookOpen, FiGitBranch, FiUsers } from "react-icons/fi";

export default function BranchDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const requestedTab = new URLSearchParams(location.search).get("tab");
  const [refresh, setRefresh] = useState(0);
  const [branch, setBranch] = useState(null);
  const [users, setUsers] = useState([]);
  const [availableUsers, setAvailableUsers] = useState([]);
  const [loadedRefresh, setLoadedRefresh] = useState(null);
  const loading = loadedRefresh !== refresh;
  const [error, setError] = useState("");
  const [tab, setTab] = useState(requestedTab === "users" ? "users" : "overview");
  const [assignOpen, setAssignOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [saving, setSaving] = useState(false);
  const [removeTarget, setRemoveTarget] = useState(null);
  const [credentials, setCredentials] = useState(null);

  useEffect(() => {
    let active = true;
    API.get(`/branches/${id}/users`)
      .then((response) => {
        if (!active) return;
        setBranch(response.data.data.branch);
        setUsers(response.data.data.users || []);
        setAvailableUsers(response.data.data.availableUsers || []);
        setError("");
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || "Unable to load branch details");
      })
      .finally(() => {
        if (active) setLoadedRefresh(refresh);
      });
    return () => { active = false; };
  }, [id, refresh]);

  const resetPassword = async (target) => {
    try {
      const response = await API.post(`/branches/${id}/users/${target._id}/reset-password`);
      setCredentials(response.data.data);
      notify.success("Temporary password generated");
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to reset password");
    }
  };

  const removeUser = async () => {
    if (!removeTarget) return;
    try {
      await API.delete(`/branches/${id}/users/${removeTarget._id}`);
      notify.success("Branch access removed");
      setRemoveTarget(null);
      setRefresh((value) => value + 1);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to remove branch access");
    }
  };

  const columns = useMemo(() => [
    { field: "name", header: "User" },
    { field: "email", header: "Login email" },
    {
      field: "roleId.name",
      header: "Role",
      body: (user) => <StatusBadge status={user.roleId?.name || user.role} />,
    },
    { field: "status", header: "Status", body: (user) => <StatusBadge status={user.status} /> },
    { field: "createdAt", header: "Added", body: (user) => <DateCell value={user.createdAt} /> },
  ], []);

  const rowActions = {
    getLabel: (user) => user.name,
    moreActions: (user) => [
      { label: "Reset password", onSelect: resetPassword },
      ...(user.roleId?.name === "Org Admin"
        ? []
        : [{ label: "Remove from branch", onSelect: setRemoveTarget }]),
    ],
  };

  const assignUser = async () => {
    if (!userId) return false;
    setSaving(true);
    try {
      await API.post(`/branches/${id}/users/${userId}`);
      notify.success("User assigned to branch");
      setAssignOpen(false);
      setUserId("");
      setRefresh((value) => value + 1);
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to assign user");
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={branch?.name || "Branch details"}
        subtitle={branch?.slug || "Manage branch details and user access."}
        breadcrumbs={[
          { label: "Organization", to: "/branches" },
          { label: "Branches", to: "/branches" },
          branch?.name || "Details",
        ]}
        actions={<SecondaryButton onClick={() => navigate("/branches")}>Back to branches</SecondaryButton>}
      />

      {credentials && (
        <section className="rounded-card border border-warning/40 bg-warning/5 p-4" role="status">
          <h2 className="font-semibold text-[var(--color-text)]">Temporary credentials</h2>
          <p className="mt-1 text-sm text-muted">{credentials.name} · {credentials.email}</p>
          <p className="mt-2 font-mono text-sm text-[var(--color-text)]">Temporary password: {credentials.temporaryPassword}</p>
          <p className="mt-1 text-xs text-muted">Share securely. The password will not be shown again and must be changed at login.</p>
          <button type="button" className="mt-2 text-sm font-medium text-[var(--color-accent)]" onClick={() => setCredentials(null)}>Dismiss</button>
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Branch status" value={branch?.status || "—"} icon={<FiGitBranch />} loading={loading} />
        <StatCard label="Branch users" value={users.length} icon={<FiUsers />} loading={loading} />
        <StatCard label="Students" value={branch?.studentCount ?? "—"} icon={<FiBookOpen />} loading={loading} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "overview", label: "Overview" },
          { value: "users", label: "Branch users" },
        ]}
      />

      {tab === "overview" ? (
        <section className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-5">
          <h2 className="font-semibold text-[var(--color-text)]">Branch information</h2>
          {error ? (
            <div className="mt-4 text-sm text-danger" role="alert">
              <p>{error}</p>
              <SecondaryButton className="mt-2" onClick={() => setRefresh((value) => value + 1)}>Retry</SecondaryButton>
            </div>
          ) : (
            <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-xs font-medium uppercase text-muted">Branch name</dt><dd className="mt-1 text-sm text-[var(--color-text)]">{branch?.name || "—"}</dd></div>
              <div><dt className="text-xs font-medium uppercase text-muted">Slug</dt><dd className="mt-1 text-sm text-[var(--color-text)]">{branch?.slug || "—"}</dd></div>
              <div><dt className="text-xs font-medium uppercase text-muted">Branch Admin</dt><dd className="mt-1 text-sm text-[var(--color-text)]">{branch?.admin ? `${branch.admin.name} · ${branch.admin.email}` : "Not assigned"}</dd></div>
              <div><dt className="text-xs font-medium uppercase text-muted">Students</dt><dd className="mt-1 text-sm text-[var(--color-text)]">{Number(branch?.studentCount || 0).toLocaleString()}</dd></div>
              <div><dt className="text-xs font-medium uppercase text-muted">Status</dt><dd className="mt-1"><StatusBadge status={branch?.status || "unknown"} /></dd></div>
              <div><dt className="text-xs font-medium uppercase text-muted">Address</dt><dd className="mt-1 text-sm text-[var(--color-text)]">{branch?.address || "—"}</dd></div>
              <div><dt className="text-xs font-medium uppercase text-muted">Created</dt><dd className="mt-1 text-sm text-[var(--color-text)]"><DateCell value={branch?.createdAt} /></dd></div>
            </dl>
          )}
        </section>
      ) : (
        <>
          <PremiumDataTable
            title="Branch users"
            subtitle="Users assigned to this branch. Org Admin access applies across the organization."
            columns={columns}
            data={users}
            loading={loading}
            error={error}
            onRetry={() => setRefresh((value) => value + 1)}
            rowActions={rowActions}
            globalFilterFields={["name", "email", "role"]}
            emptyTitle="No users assigned"
            emptyMessage="Assign an existing organization user or add a branch to create its first Branch Admin."
            hideExport
            toolbarActions={availableUsers.length > 0 && (
              <PrimaryButton onClick={() => setAssignOpen(true)}>Assign existing user</PrimaryButton>
            )}
          />
        </>
      )}

      <FormDialog
        visible={assignOpen}
        onHide={() => setAssignOpen(false)}
        title="Assign existing user"
        onSubmit={assignUser}
        saving={saving}
        submitLabel="Assign"
      >
        <Select
          label="Organization user *"
          required
          value={userId}
          onChange={(event) => setUserId(event.target.value)}
        >
          <option value="">Select a user</option>
          {availableUsers.map((user) => (
            <option key={user._id} value={user._id}>{user.name} · {user.email} · {user.roleId?.name || user.role}</option>
          ))}
        </Select>
      </FormDialog>

      <ConfirmPopup
        visible={Boolean(removeTarget)}
        onHide={() => setRemoveTarget(null)}
        header="Remove branch access?"
        message={`Remove ${removeTarget?.name || "this user"} from ${branch?.name || "this branch"}?`}
        acceptLabel="Remove access"
        accept={removeUser}
        reject={() => setRemoveTarget(null)}
      />
    </section>
  );
}
