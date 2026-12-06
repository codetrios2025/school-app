import { useSelector } from "react-redux";

export const CORE_MODULES = new Set([
  "dashboard",
  "my_subscription",
  "support_tickets",
  "school_settings",
  "academic_year",
  "roles",
  "branches",
  "profile",
  "notifications_inbox",
]);

const LEGACY_MODULE_ALIASES = {
  school_settings: ["settings"],
  branches: ["branch"],
  my_subscription: ["subscription"],
  support_tickets: ["support"],
  notifications_inbox: ["notifications"],
  profile: ["portal"],
};

export const hasPermission = (permissions, module, action, moduleAvailability, roleName) =>
  CORE_MODULES.has(module) && roleName === "Org Admin" ||
  (CORE_MODULES.has(module) || !moduleAvailability || moduleAvailability[module] === true) &&
  permissions.some((permission) => {
    const aliases = (module === "notifications_inbox" && !["view", "edit"].includes(action)) ||
      (module === "profile" && action !== "view")
      ? []
      : LEGACY_MODULE_ALIASES[module] || [];
    return [module, ...aliases].includes(permission.module) &&
      permission.action === action;
  });

export function usePermission(module, action) {
  const { permissions, permissionsStatus, user } = useSelector((state) => state.auth);
  return (
    permissionsStatus === "succeeded" &&
    hasPermission(permissions, module, action, user?.moduleAvailability, user?.roleName)
  );
}
