import { useSelector } from "react-redux";

export const hasPermission = (permissions, module, action, moduleAvailability) =>
  (!moduleAvailability || moduleAvailability[module] === true) &&
  permissions.some(
    (permission) =>
      permission.module === module && permission.action === action,
  );

export function usePermission(module, action) {
  const { permissions, permissionsStatus, user } = useSelector((state) => state.auth);
  return (
    permissionsStatus === "succeeded" &&
    hasPermission(permissions, module, action, user?.moduleAvailability)
  );
}
