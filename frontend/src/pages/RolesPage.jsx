import { useCallback, useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { FiKey, FiShield, FiUsers } from "react-icons/fi";
import API from "../services/api";
import Can from "../components/Can";
import Input from "../components/UI/Input";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import PrimaryButton from "../components/UI/PrimaryButton";
import Select from "../components/UI/Select";
import StatCard from "../components/UI/StatCard";
import StatusBadge from "../components/UI/StatusBadge";
import FormDialog from "../components/UI/FormDialog";
import ViewDialog from "../components/UI/ViewDialog";
import { PersonCell } from "../components/UI/tableTemplates";
import { fetchMyPermissions } from "../features/auth/authSlice";
import { usePermission } from "../features/auth/permissions";
import { notify } from "../utils/toast.jsx";

const PAGE_SIZE = 10;

const emptyRole = () => ({ name: "", description: "", permissions: [] });

const displayModule = (module) =>
  module.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

export default function RolesPage() {
  const dispatch = useDispatch();
  const currentUser = useSelector((state) => state.auth.user);
  const { permissionModules, permissionActions } = useSelector(
    (state) => state.auth,
  );
  const canEditRoles = usePermission("roles", "edit");
  const canDeleteRoles = usePermission("roles", "delete");
  const [roles, setRoles] = useState([]);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [rolesError, setRolesError] = useState("");
  const [rolesRefresh, setRolesRefresh] = useState(0);
  const [roleDialogOpen, setRoleDialogOpen] = useState(false);
  const [roleSaving, setRoleSaving] = useState(false);
  const [roleForm, setRoleForm] = useState(emptyRole);
  const [editingRole, setEditingRole] = useState(null);
  const [viewingRole, setViewingRole] = useState(null);
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState("");
  const [usersPage, setUsersPage] = useState(1);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersSearch, setUsersSearch] = useState("");
  const [assigningUser, setAssigningUser] = useState(null);
  const [assignmentRoleId, setAssignmentRoleId] = useState("");
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [usersRefresh, setUsersRefresh] = useState(0);

  const loadRoles = useCallback(async () => {
    const response = await API.get("/roles");
    return response.data.data || [];
  }, []);

  useEffect(() => {
    let active = true;
    loadRoles()
      .then((loadedRoles) => {
        if (!active) return;
        setRoles(loadedRoles);
        setRolesError("");
      })
      .catch((error) => {
        if (active) setRolesError(error.response?.data?.message || "Unable to load roles");
      })
      .finally(() => {
        if (active) setRolesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadRoles, rolesRefresh]);

  useEffect(() => {
    let active = true;
    API.get("/roles/users", {
      params: { page: usersPage, limit: PAGE_SIZE, search: usersSearch },
    })
      .then((response) => {
        if (!active) return;
        setUsers(response.data.data || []);
        setUsersTotal(response.data.total || 0);
        setUsersError("");
      })
      .catch((error) => {
        if (!active) return;
        setUsersError(error.response?.data?.message || "Unable to load staff users");
      })
      .finally(() => {
        if (active) setUsersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [usersPage, usersSearch, usersRefresh]);

  const systemRoleCount = useMemo(
    () => roles.filter((role) => role.isSystem).length,
    [roles],
  );

  const openCreateRole = () => {
    setEditingRole(null);
    setRoleForm(emptyRole());
    setRoleDialogOpen(true);
  };

  const openEditRole = (role) => {
    if (role.name === "Super Admin") return;
    setEditingRole(role);
    setRoleForm({
      name: role.name || "",
      description: role.description || "",
      permissions: role.permissions || [],
    });
    setRoleDialogOpen(true);
  };

  const closeRoleDialog = () => {
    setRoleDialogOpen(false);
    setEditingRole(null);
    setRoleForm(emptyRole());
  };

  const saveRole = async (event) => {
    event.preventDefault();
    setRoleSaving(true);
    try {
      const request = editingRole
        ? API.put(`/roles/${editingRole._id}`, roleForm)
        : API.post("/roles", roleForm);
      await notify.promise(request, {
        loading: editingRole ? "Saving role..." : "Creating role...",
        success: editingRole ? "Role updated" : "Role created",
        error: (error) => error.response?.data?.message || "Unable to save role",
      });
      closeRoleDialog();
      setRolesLoading(true);
      setRolesRefresh((value) => value + 1);
      if (editingRole?._id === currentUser?.roleId) {
        dispatch(fetchMyPermissions());
      }
      return true;
    } catch {
      return false;
    } finally {
      setRoleSaving(false);
    }
  };

  const deleteRole = async (role) => {
    try {
      await notify.promise(API.delete(`/roles/${role._id}`), {
        loading: "Deleting role...",
        success: "Role deleted",
        error: (error) => error.response?.data?.message || "Unable to delete role",
      });
      setRolesLoading(true);
      setRolesRefresh((value) => value + 1);
    } catch {
      return;
    }
  };

  const openAssignDialog = (staffUser) => {
    setAssigningUser(staffUser);
    setAssignmentRoleId(staffUser.roleId || "");
  };

  const closeAssignDialog = () => {
    setAssigningUser(null);
    setAssignmentRoleId("");
  };

  const saveAssignment = async (event) => {
    event.preventDefault();
    if (!assigningUser || !assignmentRoleId) return false;
    setAssignmentSaving(true);
    try {
      await notify.promise(
        API.patch(`/roles/users/${assigningUser.id}/role`, {
          roleId: assignmentRoleId,
        }),
        {
          loading: "Assigning role...",
          success: "Staff role updated",
          error: (error) => error.response?.data?.message || "Unable to assign role",
        },
      );
      const updatedUser = assigningUser.id === currentUser?.id;
      closeAssignDialog();
      setUsersLoading(true);
      setUsersRefresh((value) => value + 1);
      if (updatedUser) dispatch(fetchMyPermissions());
      return true;
    } catch {
      return false;
    } finally {
      setAssignmentSaving(false);
    }
  };

  const setPermission = (module, action, checked) => {
    setRoleForm((current) => {
      const permissions = current.permissions.filter(
        (permission) =>
          permission.module !== module || permission.action !== action,
      );
      if (checked) permissions.push({ module, action });
      return { ...current, permissions };
    });
  };

  const setModulePermissions = (module, checked) => {
    setRoleForm((current) => {
      const permissions = current.permissions.filter(
        (permission) => permission.module !== module,
      );
      if (checked) {
        permissions.push(
          ...permissionActions.map((action) => ({ module, action })),
        );
      }
      return { ...current, permissions };
    });
  };

  const setActionPermissions = (action, checked) => {
    setRoleForm((current) => {
      const permissions = current.permissions.filter(
        (permission) => permission.action !== action,
      );
      if (checked) {
        permissions.push(
          ...permissionModules.map((module) => ({ module, action })),
        );
      }
      return { ...current, permissions };
    });
  };

  const permissionKeys = useMemo(
    () =>
      new Set(
        roleForm.permissions.map(
          (permission) => `${permission.module}:${permission.action}`,
        ),
      ),
    [roleForm.permissions],
  );

  const roleColumns = [
    {
      field: "name",
      header: "Role",
      body: (role) => (
        <PersonCell
          name={role.name}
          subtext={role.description || "No description"}
        />
      ),
      style: { minWidth: "18rem" },
    },
    {
      field: "isSystem",
      header: "Type",
      body: (role) => (
        <StatusBadge tone={role.isSystem ? "info" : "neutral"}>
          {role.isSystem ? "System" : "Custom"}
        </StatusBadge>
      ),
      style: { minWidth: "8rem" },
    },
    {
      field: "permissions",
      header: "Permissions",
      sortable: false,
      body: (role) => (
        <span className="tabular-nums text-table-cell text-[var(--color-text)]">
          {role.permissions?.length || 0} granted
        </span>
      ),
      style: { minWidth: "10rem" },
    },
  ];

  const userColumns = [
    {
      field: "name",
      header: "Staff member",
      body: (staffUser) => (
        <PersonCell name={staffUser.name} subtext={staffUser.email} />
      ),
      style: { minWidth: "18rem" },
    },
    {
      field: "roleName",
      header: "Current role",
      body: (staffUser) => (
        <StatusBadge tone="neutral">{staffUser.roleName || "Unassigned"}</StatusBadge>
      ),
      style: { minWidth: "12rem" },
    },
  ];

  const roleViewStatus = viewingRole && (
    <StatusBadge tone={viewingRole.isSystem ? "info" : "neutral"}>
      {viewingRole.isSystem ? "System role" : "Custom role"}
    </StatusBadge>
  );

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Roles & Permissions"
        subtitle="Manage system roles, custom access, and staff role assignments."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Roles & Permissions"]}
        actions={
          <Can module="roles" action="create">
            <PrimaryButton onClick={openCreateRole} icon={<FiShield aria-hidden="true" />}>
              Add role
            </PrimaryButton>
          </Can>
        }
      />

      <aside className="flex flex-col gap-3 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <p>A role needs a user. Create a user in Users &amp; Staff and choose this role.</p>
        <Link to="/users-staff" className="shrink-0 font-semibold text-[var(--color-accent)] hover:underline">
          Open Users &amp; Staff
        </Link>
      </aside>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Total roles" value={roles.length} icon={<FiShield />} loading={rolesLoading} />
        <StatCard label="System roles" value={systemRoleCount} icon={<FiKey />} loading={rolesLoading} />
        <StatCard label="Custom roles" value={roles.length - systemRoleCount} icon={<FiUsers />} loading={rolesLoading} />
      </div>

      <PremiumDataTable
        permissionModule="roles"
        columns={roleColumns}
        data={roles}
        loading={rolesLoading}
        error={rolesError}
        onRetry={() => {
          setRolesLoading(true);
          setRolesRefresh((value) => value + 1);
        }}
        title="Role directory"
        subtitle="System roles are protected from deletion."
        searchPlaceholder="Search roles"
        globalFilterFields={["name", "description"]}
        rowActions={{
          view: setViewingRole,
          edit: openEditRole,
          delete: deleteRole,
          canEdit: (role) => canEditRoles && role.name !== "Super Admin",
          canDelete: (role) => canDeleteRoles && !role.isSystem,
          getLabel: (role) => role.name || "role",
        }}
        emptyTitle="No roles found"
        emptyMessage="Create a custom role to define a tailored permission set."
      />

      <PremiumDataTable
        permissionModule="roles"
        columns={userColumns}
        data={users}
        loading={usersLoading}
        error={usersError}
        onRetry={() => {
          setUsersLoading(true);
          setUsersRefresh((value) => value + 1);
        }}
        title="Staff role assignments"
        subtitle="Assign one of the configured system or custom roles to a staff account."
        searchPlaceholder="Search staff members"
        searchValue={usersSearch}
        onSearchChange={(value) => {
          setUsersLoading(true);
          setUsersSearch(value);
          setUsersPage(1);
        }}
        rowActions={{
          edit: openAssignDialog,
          getLabel: (staffUser) => staffUser.name || "staff member",
        }}
        rows={PAGE_SIZE}
        rowsPerPageOptions={[PAGE_SIZE]}
        totalRecords={usersTotal}
        first={(usersPage - 1) * PAGE_SIZE}
        lazy
        onPage={(event) => {
          setUsersLoading(true);
          setUsersPage(Math.floor(event.first / event.rows) + 1);
        }}
        globalFilterFields={["name", "email", "roleName"]}
        emptyTitle="No staff accounts found"
        emptyMessage="Staff accounts with administrator or teacher access will appear here."
      />

      <FormDialog
        key={`${roleDialogOpen}-${editingRole?._id || "new"}`}
        visible={roleDialogOpen}
        onHide={closeRoleDialog}
        title={editingRole ? "Edit role" : "Create role"}
        subtitle="Select the modules and actions available to this role."
        size="lg"
        onSubmit={saveRole}
        saving={roleSaving}
        submitLabel={editingRole ? "Save changes" : "Create role"}
      >
        <Input
          label="Role name *"
          required
          maxLength={60}
          value={roleForm.name}
          disabled={Boolean(editingRole?.isSystem)}
          onChange={(event) =>
            setRoleForm((current) => ({ ...current, name: event.target.value }))
          }
          placeholder="e.g. Office Manager"
        />
        <label className="premium-field block">
          <span className="premium-field-label mb-1.5 block">Description</span>
          <textarea
            value={roleForm.description}
            maxLength={500}
            rows={2}
            onChange={(event) =>
              setRoleForm((current) => ({
                ...current,
                description: event.target.value,
              }))
            }
            className="premium-form-control w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm"
          />
        </label>
        <fieldset className="min-w-0 md:col-span-2">
          <legend className="premium-field-label mb-2">Permission matrix</legend>
          <div className="overflow-x-auto rounded-card border border-[var(--color-border)]">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead className="bg-[var(--color-app-bg)]">
                <tr>
                  <th scope="col" className="p-3 text-table-header text-muted">Module</th>
                  {permissionActions.map((action) => {
                    const selectedCount = permissionModules.filter((module) =>
                      permissionKeys.has(`${module}:${action}`),
                    ).length;
                    return (
                      <th key={action} scope="col" className="p-3 text-center text-table-header text-muted">
                        <label className="inline-flex items-center gap-2">
                          {displayModule(action)}
                          <input
                            type="checkbox"
                            aria-label={`Select all ${action} permissions`}
                            checked={permissionModules.length > 0 && selectedCount === permissionModules.length}
                            onChange={(event) => setActionPermissions(action, event.target.checked)}
                            className="accent-[var(--color-primary)]"
                          />
                        </label>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {permissionModules.map((module) => {
                  const selectedCount = permissionActions.filter((action) =>
                    permissionKeys.has(`${module}:${action}`),
                  ).length;
                  return (
                    <tr key={module} className="border-t border-[var(--color-border)]">
                      <th scope="row" className="p-3 text-table-cell font-medium text-[var(--color-text)]">
                        <label className="inline-flex items-center gap-2">
                          {displayModule(module)}
                          <input
                            type="checkbox"
                            aria-label={`Select all ${displayModule(module)} permissions`}
                            checked={permissionActions.length > 0 && selectedCount === permissionActions.length}
                            onChange={(event) => setModulePermissions(module, event.target.checked)}
                            className="accent-[var(--color-primary)]"
                          />
                        </label>
                      </th>
                      {permissionActions.map((action) => (
                        <td key={action} className="p-3 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${displayModule(action)} ${displayModule(module)}`}
                            checked={permissionKeys.has(`${module}:${action}`)}
                            onChange={(event) =>
                              setPermission(module, action, event.target.checked)
                            }
                            className="h-4 w-4 accent-[var(--color-primary)]"
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </fieldset>
      </FormDialog>

      <ViewDialog
        visible={Boolean(viewingRole)}
        onHide={() => setViewingRole(null)}
        title={viewingRole?.name || "Role"}
        subtitle={viewingRole?.description || "Role permissions"}
        status={roleViewStatus}
        onEdit={
          canEditRoles && viewingRole && viewingRole.name !== "Super Admin"
            ? () => {
                const role = viewingRole;
                setViewingRole(null);
                openEditRole(role);
              }
            : undefined
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {permissionModules.map((module) => {
            const granted = (viewingRole?.permissions || [])
              .filter((permission) => permission.module === module)
              .map((permission) => displayModule(permission.action));
            if (!granted.length) return null;
            return (
              <section key={module} className="rounded-control border border-[var(--color-border)] p-3">
                <h3 className="font-semibold text-[var(--color-text)]">
                  {displayModule(module)}
                </h3>
                <p className="mt-1 text-muted-copy text-muted">{granted.join(", ")}</p>
              </section>
            );
          })}
        </div>
      </ViewDialog>

      <FormDialog
        key={assigningUser?.id || "closed"}
        visible={Boolean(assigningUser)}
        onHide={closeAssignDialog}
        title="Assign staff role"
        subtitle={assigningUser ? `${assigningUser.name} · ${assigningUser.email}` : ""}
        size="sm"
        onSubmit={saveAssignment}
        saving={assignmentSaving}
        submitLabel="Assign role"
        submitDisabled={!assignmentRoleId}
      >
        <Select
          label="Role *"
          required
          value={assignmentRoleId}
          onChange={(event) => setAssignmentRoleId(event.target.value)}
          className="md:col-span-2"
        >
          <option value="">Select a role</option>
          {roles.map((role) => (
            <option
              key={role._id}
              value={role._id}
              disabled={
                role.name === "Super Admin" &&
                currentUser?.roleName !== "Super Admin"
              }
            >
              {role.name}
            </option>
          ))}
        </Select>
      </FormDialog>
    </section>
  );
}
