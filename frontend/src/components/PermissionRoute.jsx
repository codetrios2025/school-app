import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Navigate, useLocation } from "react-router-dom";
import { fetchMyPermissions } from "../features/auth/authSlice";
import { hasPermission } from "../features/auth/permissions";
import NoAccessPage from "../pages/NoAccessPage";
import PrivateRoute from "./PrivateRoute";
import SkeletonLoader from "./UI/SkeletonLoader";

export default function PermissionRoute({
  module,
  action,
  roles,
  children,
}) {
  const dispatch = useDispatch();
  const location = useLocation();
  const { token, user, permissions, permissionsStatus, permissionsError } =
    useSelector((state) => state.auth);

  useEffect(() => {
    if (token && user?.userType !== "platform" && permissionsStatus === "idle") {
      dispatch(fetchMyPermissions());
    }
  }, [dispatch, token, permissionsStatus, user?.userType]);

  if (user?.userType === "platform") {
    return <Navigate to="/platform/dashboard" replace />;
  }

  return (
    <PrivateRoute>
      {permissionsStatus === "idle" || permissionsStatus === "loading" ? (
        <section className="flex min-h-[50vh] items-center justify-center p-8">
          <SkeletonLoader ariaHidden height="2.5rem" width="12rem" />
          <span className="sr-only">Checking access</span>
        </section>
      ) : permissionsStatus === "failed" ? (
        <NoAccessPage
          error={permissionsError}
          onRetry={() => dispatch(fetchMyPermissions())}
        />
      ) : (
        !hasPermission(permissions, module, action, user?.moduleAvailability, user?.roleName) ||
        (roles && !roles.includes(user?.role)) ? (
          <Navigate
            to="/no-access"
            replace
            state={{ from: location.pathname }}
          />
        ) : (
          children
        )
      )}
    </PrivateRoute>
  );
}
