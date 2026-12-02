import { useSelector } from "react-redux";

export const hasPermission = (permissions, module, action) =>
  permissions.some(
    (permission) =>
      permission.module === module && permission.action === action,
  );

export function usePermission(module, action) {
  const { permissions, permissionsStatus } = useSelector((state) => state.auth);
  return (
    permissionsStatus === "succeeded" &&
    hasPermission(permissions, module, action)
  );
}
