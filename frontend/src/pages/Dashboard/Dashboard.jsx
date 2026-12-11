import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import API from "../../services/api";
import { useEffect, useState } from "react";
import AdminDashboard from "../AdminDashboard";
import { Navigate } from "react-router-dom";
import TeacherDashboard from "../TeacherDashboard";
import { PageHeader, StatCard } from "../../components/UI";
import { usePermission } from "../../features/auth/permissions";
import { notify } from "../../utils/toast.jsx";

function OperationsDashboard() {
  const canViewPayroll = usePermission("payroll", "view");
  const canViewLibrary = usePermission("library", "view");
  const [payroll, setPayroll] = useState(null);
  const [library, setLibrary] = useState(null);

  useEffect(() => {
    let active = true;
    const tasks = [];
    if (canViewPayroll) tasks.push(API.get("/payroll/summary").then((response) => {
      if (active) setPayroll(response.data.data);
    }));
    if (canViewLibrary) tasks.push(API.get("/library/summary").then((response) => {
      if (active) setLibrary(response.data.data);
    }));
    Promise.all(tasks).catch((error) => {
      if (active) notify.error(error.response?.data?.message || "Unable to load module summary.");
    });
    return () => { active = false; };
  }, [canViewLibrary, canViewPayroll]);

  return (
    <div className="space-y-5">
      <PageHeader title="Dashboard" description="Your current module summary." breadcrumbs={["Dashboard"]} />
      {canViewPayroll && (
        <Link to="/payroll" className="block rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]">
          <StatCard label={`Payroll for ${payroll?.month || "this month"}`} value={payroll?.status || "Loading"} detail="Open payroll" />
        </Link>
      )}
      {canViewLibrary && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Books issued today" value={library?.issuedToday ?? 0} />
          <StatCard label="Due today" value={library?.dueToday ?? 0} />
          <StatCard label="Overdue" value={library?.overdue ?? 0} />
          <StatCard label="Fines collected this month" value={`₹${((library?.finesCollectedThisMonthPaise || 0) / 100).toLocaleString("en-IN")}`} />
        </div>
      )}
      {canViewLibrary && <Link to="/library" className="text-sm font-semibold text-primary-700">Open Library</Link>}
    </div>
  );
}

export default function Dashboard() {
  const user = useSelector((state) => state.auth.user);
  const canViewPayroll = usePermission("payroll", "view");
  const canViewLibrary = usePermission("library", "view");

  if (!user) return null;

  if (user.role === "admin" && ["Org Admin", "Branch Admin", "Admin", "Super Admin", "Principal"].includes(user.roleName)) return <AdminDashboard />;
  if (canViewPayroll || canViewLibrary) return <OperationsDashboard />;
  if (user.role === "teacher") return <TeacherDashboard />;
  if (user.role === "staff") return <Navigate to="/my-hr" replace />;
  if (user.role === "parent" || user.role === "student")
    return <Navigate to="/portal/dashboard" replace />;

  return <div>No dashboard available</div>;
}
