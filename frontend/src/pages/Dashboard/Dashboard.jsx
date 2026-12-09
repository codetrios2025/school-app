import { useSelector } from "react-redux";
import AdminDashboard from "../AdminDashboard";
import { Navigate } from "react-router-dom";
import TeacherDashboard from "../TeacherDashboard";

export default function Dashboard() {
  const user = useSelector((state) => state.auth.user);

  if (!user) return null;

  if (user.role === "admin") return <AdminDashboard />;
  if (user.role === "teacher") return <TeacherDashboard />;
  if (user.role === "staff") return <Navigate to="/my-hr" replace />;
  if (user.role === "parent" || user.role === "student")
    return <Navigate to="/portal/dashboard" replace />;

  return <div>No dashboard available</div>;
}
