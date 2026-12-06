import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import Sidebar from "./Sidebar/Sidebar";
import Header from "./Header/Header";
import "./DashboardLayout.module.css";
import { loginSuccess } from "../features/auth/authSlice";

export default function DashboardLayout() {
  const location = useLocation();
  const dispatch = useDispatch();
  const { token, user } = useSelector((state) => state.auth);
  const selectedYearId = useSelector((state) => state.academicYear.selectedYearId);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("school-app-sidebar-collapsed") === "true",
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [academicYearNotice, setAcademicYearNotice] = useState(null);

  useEffect(() => {
    const showNotice = (event) => setAcademicYearNotice(event.detail || {
      message: "No academic year covers today.",
      action: { label: "Go to Academic Year", path: "/academic-years" },
    });
    window.addEventListener("academic-year-required", showNotice);
    return () => window.removeEventListener("academic-year-required", showNotice);
  }, []);

  if (!token) return <Navigate to="/login" replace />;
  if (user?.userType === "platform") {
    return <Navigate to={user.mustChangePassword ? "/platform/change-password" : "/platform/dashboard"} replace />;
  }
  if (!user?.branchId && (user?.branches || []).length > 1) {
    return <Navigate to="/choose-branch" replace />;
  }
  if (user?.mustChangePassword) return <Navigate to="/change-password" replace />;

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      localStorage.setItem("school-app-sidebar-collapsed", String(next));
      return next;
    });
  };

  const endImpersonation = () => {
    const token = sessionStorage.getItem("platformOriginToken");
    const platformUser = sessionStorage.getItem("platformOriginUser");
    if (!token || !platformUser) return;
    dispatch(loginSuccess({ token, user: JSON.parse(platformUser) }));
    sessionStorage.removeItem("platformOriginToken");
    sessionStorage.removeItem("platformOriginUser");
    window.location.assign("/platform/organizations");
  };

  return (
    <div className="h-dvh overflow-hidden bg-[var(--color-app-bg)] text-[var(--color-text)]">
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-[1050] bg-primary-950/40 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        id="school-navigation"
        className={`fixed inset-y-0 left-0 z-[1100] w-72 transform border-r border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] shadow-xl transition-[width,transform] duration-200 lg:shadow-none ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        } ${collapsed ? "lg:w-[var(--sidebar-collapsed-width)]" : "lg:w-72"} lg:translate-x-0`}
      >
        <Sidebar
          collapsed={collapsed && !mobileOpen}
          onToggleCollapsed={toggleCollapsed}
          onCloseMobile={() => setMobileOpen(false)}
        />
      </aside>

      <div className={`h-dvh min-w-0 transition-[margin] duration-200 ${collapsed ? "lg:ml-[var(--sidebar-collapsed-width)]" : "lg:ml-72"}`}>
        <div
          role="banner"
          className={`fixed left-0 right-0 top-0 z-[1000] h-[72px] border-b border-[var(--color-border)] bg-[var(--color-card)] shadow-sm ${collapsed ? "lg:left-[var(--sidebar-collapsed-width)]" : "lg:left-72"}`}
        >
          <Header onOpenMenu={() => setMobileOpen(true)} />
        </div>
        <main className="h-full min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain bg-[var(--color-app-bg)] pt-[72px]">
          <div className="mx-auto min-h-full w-full max-w-[1680px]">
            {user?.tenantReadOnly && (
              <div role="alert" className="mx-4 mt-4 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-[var(--color-text)] sm:mx-6 lg:mx-8">
                {user.readOnlyReason || "This organization is read-only until its subscription is renewed."}
              </div>
            )}
            {academicYearNotice && (
              <div role="alert" className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-[var(--color-text)] sm:mx-6 lg:mx-8">
                <span>{academicYearNotice.message || "No academic year covers today."}</span>
                <div className="flex items-center gap-3">
                  <Link
                    className="font-semibold text-[var(--color-primary)] hover:underline"
                    to={academicYearNotice.action?.path || "/academic-years"}
                    onClick={() => setAcademicYearNotice(null)}
                  >
                    Go to Academic Year
                  </Link>
                  <button type="button" className="text-muted hover:text-[var(--color-text)]" onClick={() => setAcademicYearNotice(null)} aria-label="Dismiss academic year notice">Dismiss</button>
                </div>
              </div>
            )}
            {user?.impersonatedBy && (
              <div role="status" className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm sm:mx-6 lg:mx-8">
                <span>Impersonating as {user.name} · {user.impersonatedBy.email}. This session expires in 15 minutes.</span>
                <button type="button" className="font-semibold text-[var(--color-accent)]" onClick={endImpersonation}>End impersonation</button>
              </div>
            )}
            <div key={`${location.pathname}:${selectedYearId || "current"}`} className="min-w-0 animate-fade-in">
              <Outlet />
            </div>
            <footer className="px-4 pb-5 pt-4 text-center text-xs text-muted sm:px-6 lg:px-8">
              © {new Date().getFullYear()} Holy Child Public School · School Management
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}