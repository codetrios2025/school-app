import { usePermission } from "../features/auth/permissions";

export default function Can({ module, action, children, fallback = null }) {
  return usePermission(module, action) ? children : fallback;
}
