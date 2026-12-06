import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiKey, FiPlus, FiUsers } from "react-icons/fi";
import API from "../services/api";
import FormDialog from "../components/UI/FormDialog";
import Input from "../components/UI/Input";
import { EmailInput, NameInput, PhoneInput } from "../components/UI/ValidatedInputs";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import PrimaryButton from "../components/UI/PrimaryButton";
import Select from "../components/UI/Select";
import StatCard from "../components/UI/StatCard";
import { PersonCell, StatusBadge } from "../components/UI/tableTemplates";
import { notify } from "../utils/toast.jsx";

const emptyForm = () => ({
  name: "",
  email: "",
  phone: "",
  roleId: "",
  branchIds: [],
  defaultBranchId: "",
  password: "",
  status: "active",
});

export default function UsersStaffPage() {
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [credentials, setCredentials] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [staffResponse, rolesResponse, branchesResponse] = await Promise.all([
        API.get("/roles/staff"),
        API.get("/roles"),
        API.get("/branches/mine"),
      ]);
      setUsers(staffResponse.data.data || []);
      setRoles((rolesResponse.data.data || []).filter((role) => role.name !== "Super Admin"));
      setBranches(branchesResponse.data.data || []);
      setError("");
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load users and staff.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refresh]);

  const openCreate = () => {
    setEditingUser(null);
    setForm(emptyForm());
    setDialogOpen(true);
  };

  const openEdit = (user) => {
    setEditingUser(user);
    setForm({
      ...emptyForm(),
      name: user.name || "",
      email: user.email || "",
      phone: user.phone || "",
      roleId: user.roleId?._id || "",
      branchIds: (user.branchIds || []).map((branch) => branch._id),
      defaultBranchId: user.defaultBranchId || user.branchId || "",
      status: user.status || "active",
    });
    setDialogOpen(true);
  };

  const toggleBranch = (branchId) => {
    setForm((current) => {
      const branchIds = current.branchIds.includes(branchId)
        ? current.branchIds.filter((id) => id !== branchId)
        : [...current.branchIds, branchId];
      return {
        ...current,
        branchIds,
        defaultBranchId: branchIds.includes(current.defaultBranchId)
          ? current.defaultBranchId
          : branchIds[0] || "",
      };
    });
  };

  const submit = async () => {
    setSaving(true);
    try {
      const response = await notify.promise(
        editingUser
          ? API.patch(`/roles/staff/${editingUser._id}`, {
            name: form.name,
            email: form.email,
            phone: form.phone,
            roleId: form.roleId,
            branchIds: form.branchIds,
            defaultBranchId: form.defaultBranchId,
            status: form.status,
          })
          : API.post("/roles/staff", form),
        {
          loading: editingUser ? "Saving user..." : "Creating user...",
          success: editingUser ? "User updated" : "User created",
          error: (requestError) => requestError.response?.data?.message || "Unable to save user.",
        },
      );
      if (response.data.credentials) setCredentials(response.data.credentials);
      setDialogOpen(false);
      setRefresh((value) => value + 1);
      return true;
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  };

  const resetPassword = async (user) => {
    try {
      const response = await notify.promise(API.post(`/roles/staff/${user._id}/reset-password`), {
        loading: "Resetting password...",
        success: "Temporary password generated",
        error: (requestError) => requestError.response?.data?.message || "Unable to reset password.",
      });
      setCredentials(response.data.credentials);
    } catch {
      // The toast displays the API error.
    }
  };

  const toggleStatus = async (user) => {
    try {
      await notify.promise(API.patch(`/roles/staff/${user._id}`, {
        status: user.status === "active" ? "inactive" : "active",
      }), {
        loading: "Updating user...",
        success: `User ${user.status === "active" ? "deactivated" : "activated"}`,
        error: (requestError) => requestError.response?.data?.message || "Unable to update user.",
      });
      setRefresh((value) => value + 1);
    } catch {
      // The toast displays the API error.
    }
  };

  const columns = useMemo(() => [
    { field: "name", header: "User", body: (user) => <PersonCell name={user.name} subtext={user.email} /> },
    { field: "roleName", header: "Role", body: (user) => <StatusBadge status={user.roleName} /> },
    {
      field: "branchIds",
      header: "Branches",
      body: (user) => (
        <div className="flex flex-wrap gap-1">
          {(user.branchIds || []).map((branch) => <StatusBadge key={branch._id} status={branch.name} />)}
        </div>
      ),
    },
    { field: "status", header: "Status", body: (user) => <StatusBadge status={user.status} /> },
  ], []);

  const rowActions = {
    getLabel: (user) => user.name,
    edit: openEdit,
    moreActions: (user) => [
      { label: "Reset password", onSelect: resetPassword },
      { label: user.status === "active" ? "Deactivate" : "Activate", onSelect: toggleStatus },
    ],
  };

  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Users & Staff"
        description="Create organization accounts, assign roles and branch access, and manage credentials."
        breadcrumbs={[{ label: "System" }, { label: "Roles & Permissions", to: "/roles" }, "Users & Staff"]}
        actions={<Link to="/roles" className="text-sm font-medium text-[var(--color-accent)] hover:underline">Roles & Permissions</Link>}
      />

      {credentials && (
        <section className="rounded-card border border-warning/40 bg-warning/5 p-4" role="status">
          <h2 className="font-semibold text-[var(--color-text)]">Temporary credentials</h2>
          <p className="mt-1 text-sm text-muted">{credentials.name} · {credentials.email}</p>
          <p className="mt-2 font-mono text-sm text-[var(--color-text)]">Temporary password: {credentials.temporaryPassword}</p>
          <p className="mt-1 text-xs text-muted">Share securely. The user must change this password at their next login.</p>
          <button type="button" className="mt-2 text-sm font-medium text-[var(--color-accent)]" onClick={() => setCredentials(null)}>Dismiss</button>
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Organization users" value={users.length} icon={<FiUsers />} loading={loading} />
        <StatCard label="Active users" value={users.filter((user) => user.status === "active").length} icon={<FiKey />} loading={loading} />
      </div>

      <PremiumDataTable
        title="Organization users"
        subtitle="Accounts can be assigned to more than one active branch."
        columns={columns}
        data={users}
        loading={loading}
        error={error}
        onRetry={() => setRefresh((value) => value + 1)}
        onAdd={openCreate}
        addLabel="Add user"
        addIcon={<FiPlus aria-hidden="true" />}
        permissionModule="roles"
        rowActions={rowActions}
        emptyTitle="No users found"
        emptyMessage="Create an organization user and assign an appropriate role and branch access."
      />

      <FormDialog
        visible={dialogOpen}
        onHide={() => setDialogOpen(false)}
        title={editingUser ? "Edit user" : "Add user"}
        subtitle="Assign an organization role and one or more active branches."
        onSubmit={submit}
        saving={saving}
        submitLabel={editingUser ? "Save changes" : "Create user"}
        size="lg"
      >
        <NameInput label="Full name *" required maxLength={60} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
        <EmailInput label="Email *" required value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} />
        <PhoneInput label="Phone" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} />
        <Select label="Organization role *" required value={form.roleId} onChange={(event) => setForm((current) => ({ ...current, roleId: event.target.value }))}>
          <option value="">Select a role</option>
          {roles.map((role) => <option key={role._id} value={role._id}>{role.name}</option>)}
        </Select>
        {!editingUser && (
          <Input
            label="Temporary password"
            type="password"
            minLength={8}
            autoComplete="new-password"
            hint="Leave blank to generate a temporary password."
            value={form.password}
            onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
          />
        )}
        {editingUser && (
          <Select label="Status" value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        )}
        <fieldset className="md:col-span-2">
          <legend className="premium-field-label mb-2">Branch access *</legend>
          {branches.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {branches.map((branch) => (
                <label key={branch._id} className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] p-3 text-sm text-[var(--color-text)]">
                  <input type="checkbox" checked={form.branchIds.includes(branch._id)} onChange={() => toggleBranch(branch._id)} />
                  <span>{branch.name}{branch.status !== "active" ? ` (${branch.status})` : ""}</span>
                </label>
              ))}
            </div>
          ) : <p className="text-sm text-muted">No active branches are available.</p>}
        </fieldset>
        <Select label="Default branch *" required value={form.defaultBranchId} onChange={(event) => setForm((current) => ({ ...current, defaultBranchId: event.target.value }))}>
          <option value="">Select a default branch</option>
          {branches.filter((branch) => form.branchIds.includes(branch._id)).map((branch) => <option key={branch._id} value={branch._id}>{branch.name}</option>)}
        </Select>
      </FormDialog>
    </section>
  );
}
