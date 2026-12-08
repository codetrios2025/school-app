const PLATFORM_ACTIONS = ["view", "create", "edit", "delete", "export"];

const PLATFORM_MENU_ITEMS = [
  { key: "dashboard", label: "Platform Dashboard" },
  { key: "organizations", label: "Organizations" },
  { key: "branches", label: "Branches" },
  { key: "subscriptions", label: "Subscriptions" },
  { key: "plans", label: "Plans & Pricing" },
  { key: "invoices", label: "Payments & Invoices" },
  { key: "platform_users", label: "Platform Users" },
  { key: "support", label: "Support Tickets" },
  { key: "modules", label: "Module / Feature Control" },
  { key: "reports", label: "Platform Reports" },
  { key: "audit_logs", label: "Audit Logs" },
  { key: "backups", label: "Backups" },
  { key: "settings", label: "System Settings" },
];

const permissionsFor = (grants) =>
  Object.entries(grants).flatMap(([menu, actions]) =>
    actions.map((action) => `${menu}:${action}`),
  );

const allPermissions = permissionsFor(
  Object.fromEntries(PLATFORM_MENU_ITEMS.map(({ key }) => [key, PLATFORM_ACTIONS])),
);

const PLATFORM_ROLE_DEFINITIONS = [
  {
    role: "super_admin",
    name: "Super Admin",
    description: "Full access to every platform menu and action.",
    permissions: ["*"],
  },
  {
    role: "support",
    name: "Support",
    description: "View organizations and manage support tickets.",
    permissions: permissionsFor({
      organizations: ["view"],
      support: ["view", "edit"],
    }),
  },
  {
    role: "billing",
    name: "Billing",
    description: "Manage subscriptions, invoices, payments, and reports.",
    permissions: permissionsFor({
      organizations: ["view"],
      subscriptions: ["view", "edit"],
      plans: ["view"],
      invoices: ["view", "create", "edit", "export"],
      reports: ["view", "export"],
    }),
  },
];

const PLATFORM_ROLE_PERMISSIONS = Object.fromEntries(
  PLATFORM_ROLE_DEFINITIONS.map(({ role, permissions }) => [role, permissions]),
);

const PLATFORM_PERMISSION_KEYS = new Set([
  ...allPermissions,
  "support:reply",
  "organizations:impersonate",
]);

module.exports = {
  PLATFORM_ACTIONS,
  PLATFORM_MENU_ITEMS,
  PLATFORM_PERMISSION_KEYS,
  PLATFORM_ROLE_DEFINITIONS,
  PLATFORM_ROLE_PERMISSIONS,
};
