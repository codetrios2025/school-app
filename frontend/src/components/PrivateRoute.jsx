import { Navigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";

export default function PrivateRoute({ children }) {
  const location = useLocation();
  const { token, user } = useSelector((state) => state.auth);
  if (!token) return <Navigate to="/login" replace />;
  if (user?.userType === "platform") {
    return <Navigate to={user.mustChangePassword ? "/platform/change-password" : "/platform/dashboard"} replace />;
  }
  if (
    location.pathname !== "/choose-branch" &&
    !user?.branchId &&
    (user?.branches || []).length > 1
  ) {
    return <Navigate to="/choose-branch" replace />;
  }
  return children;
}
