import { useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import Sidebar from "./Sidebar/Sidebar";
import Header from "./Header/Header";

export default function PlatformLayout() {
  const location = useLocation();
  const { token, user } = useSelector((state) => state.auth);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("school-app-sidebar-collapsed") === "true",
  );
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!token) return <Navigate to="/platform/login" replace />;
  if (user?.userType !== "platform") return <Navigate to="/dashboard" replace />;
  if (
    user.mustChangePassword &&
    location.pathname !== "/platform/change-password"
  ) {
    return <Navigate to="/platform/change-password" replace />;
  }
  if (!user.mustChangePassword && location.pathname === "/platform/change-password") {
    return <Navigate to="/platform/dashboard" replace />;
  }

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      localStorage.setItem("school-app-sidebar-collapsed", String(next));
      return next;
    });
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
          platform
        />
      </aside>

      <div className={`h-dvh min-w-0 transition-[margin] duration-200 ${collapsed ? "lg:ml-[var(--sidebar-collapsed-width)]" : "lg:ml-72"}`}>
        <div
          role="banner"
          className={`fixed left-0 right-0 top-0 z-[1000] h-[72px] border-b border-[var(--color-border)] bg-[var(--color-card)] shadow-sm ${collapsed ? "lg:left-[var(--sidebar-collapsed-width)]" : "lg:left-72"}`}
        >
          <Header onOpenMenu={() => setMobileOpen(true)} platform />
        </div>
        <main className="h-full min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain bg-[var(--color-app-bg)] pt-[72px]">
          <div className="mx-auto min-h-full w-full max-w-[1680px]">
            <div key={location.pathname} className="min-w-0 animate-fade-in">
              <Outlet />
            </div>
            <footer className="px-4 pb-5 pt-4 text-center text-xs text-muted sm:px-6 lg:px-8">
              © {new Date().getFullYear()} EduSmart · Platform Administration
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}
