import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import Logo from "../../assets/images/school-logo.png";
import UserImg from "../../assets/images/user.png";
import API from "../../services/api";
import { logout } from "../../features/auth/authSlice";
import { notify } from "../../utils/toast.jsx";
import IconButton from "../../components/UI/IconButton";
import {
  FiBarChart2,
  FiBookOpen,
  FiCalendar,
  FiClock,
  FiChevronLeft,
  FiDollarSign,
  FiAward,
  FiFileText,
  FiHome,
  FiInbox,
  FiLogOut,
  FiSettings,
  FiShield,
  FiSend,
  FiUser,
  FiUsers,
  FiX,
} from "react-icons/fi";
import { useNavigate } from "react-router-dom";
import styles from "../DashboardLayout.module.css";
import { hasPermission } from "../../features/auth/permissions";

export default function Sidebar({ collapsed = false, onToggleCollapsed, onCloseMobile }) {
  const location = useLocation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, permissions, permissionsStatus } = useSelector(
    (state) => state.auth,
  );
  const isPortalUser = ["parent", "student"].includes(user?.role);
  const [schoolName, setSchoolName] = useState("Holy Child Public School");
  const [schoolLogo, setSchoolLogo] = useState(Logo);

  useEffect(() => {
    let active = true;
    let logoUrl = "";
    const loadSchoolIdentity = async () => {
      try {
        const response = await API.get(isPortalUser ? "/portal/identity" : "/school-settings");
        const settings = response.data.data || {};
        if (!active) return;
        if (settings.schoolName) setSchoolName(settings.schoolName);
        if (settings.logoUrl) {
          try {
            const logoResponse = await API.get(settings.logoUrl, {
              responseType: "blob",
            });
            const loadedLogoUrl = URL.createObjectURL(logoResponse.data);
            if (active) {
              logoUrl = loadedLogoUrl;
              setSchoolLogo(loadedLogoUrl);
            } else {
              URL.revokeObjectURL(loadedLogoUrl);
            }
          } catch (error) {
            if (active) {
              notify.error(
                error.response?.data?.message || "Unable to load school logo",
              );
            }
          }
        }
      } catch (error) {
        if (active) {
          notify.error(
            error.response?.data?.message || "Unable to load school branding",
          );
        }
      }
    };
    loadSchoolIdentity();
    return () => {
      active = false;
      if (logoUrl) URL.revokeObjectURL(logoUrl);
    };
  }, [isPortalUser]);

  const role = user?.role;
  const portalSections = [
    {
      title: "Portal",
      items: [
        { name: "Dashboard", path: "/portal/dashboard", icon: <FiHome />, module: "portal", action: "view" },
        { name: "Attendance", path: "/portal/attendance", icon: <FiCalendar />, module: "portal", action: "view" },
        { name: "Timetable", path: "/portal/timetable", icon: <FiClock />, module: "portal", action: "view" },
        { name: "Assignments", path: "/portal/assignments", icon: <FiFileText />, module: "portal", action: "view" },
        { name: "Results", path: "/portal/results", icon: <FiAward />, module: "portal", action: "view" },
        { name: "Fees", path: "/portal/fees", icon: <FiDollarSign />, module: "portal", action: "view" },
        { name: "Notifications", path: "/portal/notifications", icon: <FiInbox />, module: "portal", action: "view" },
        { name: "Profile", path: "/portal/profile", icon: <FiUser />, module: "portal", action: "view" },
      ],
    },
  ];
  const managementSections = [
    {
      title: "Main",
      items: [{ name: "Dashboard", path: "/dashboard", icon: <FiHome />, module: "dashboard", action: "view" }],
    },
    {
      title: "Academics",
      items: [
        { name: "Classes", path: "/classes", icon: <FiBookOpen />, module: "classes", action: "view" },
        { name: "Subjects", path: "/subjects", icon: <FiFileText />, module: "subjects", action: "view" },
        { name: "Exams", path: "/exams", icon: <FiAward />, module: "exams", action: "view" },
        { name: "Timetable", path: "/timetable", icon: <FiClock />, module: "timetable", action: "view" },
        { name: "Assignments", path: "/assignments", icon: <FiCalendar />, module: "assignments", action: "view", roles: ["admin", "teacher"] },
        { name: "Attendance", path: "/attendance", icon: <FiCalendar />, module: "attendance", action: "view", roles: ["admin", "teacher"] },
        { name: "Attendance Reports", path: "/attendance-history", icon: <FiBarChart2 />, module: "attendance_reports", action: "view", roles: ["admin", "teacher"] },
        { name: "My Attendance", path: "/my-attendance", icon: <FiBarChart2 />, module: "attendance", action: "view", roles: ["student", "parent"] },
        { name: "Reports", path: "/reports", icon: <FiFileText />, module: "attendance_reports", action: "view", roles: ["admin", "teacher"] },
        { name: "Academic Years", path: "/academic-years", icon: <FiClock />, module: "academic_year", action: "view" },
        { name: "Promotions", path: "/promotions", icon: <FiUsers />, module: "academic_year", action: "create" },
      ],
    },
    {
      title: "People",
      items: [
        { name: "Students", path: "/students", icon: <FiUsers />, module: "students", action: "view", roles: ["admin", "teacher"] },
        { name: "Teachers", path: "/teachers", icon: <FiUser />, module: "teachers", action: "view", roles: ["admin"] },
      ],
    },
    {
      title: "Finance",
      items: [{ name: "Fees", path: "/fees", icon: <FiDollarSign />, module: "fees", action: "view" }],
    },
    {
      title: "Communication",
      items: [
        { name: "Notification", path: "/notification", icon: <FiSend />, module: "notifications", action: "create", roles: ["admin", "teacher"] },
        { name: "Notification Inbox", path: "/notification-inbox", icon: <FiInbox />, module: "notifications", action: "view" },
        { name: "Notification History", path: "/notification-history", icon: <FiFileText />, module: "notifications", action: "view", roles: ["admin", "teacher"] },
      ],
    },
    {
      title: "System",
      items: [
        { name: "School Settings", path: "/school-settings", icon: <FiSettings />, module: "settings", action: "view" },
        { name: "Roles & Permissions", path: "/roles", icon: <FiShield />, module: "roles", action: "view" },
      ],
    },
  ];
  const sections = (isPortalUser ? portalSections : managementSections).map((section) => ({
    ...section,
    items: section.items.filter((item) => (
      permissionsStatus === "succeeded" &&
      hasPermission(permissions, item.module, item.action) &&
      (!item.roles || item.roles.includes(role))
    )),
  })).filter((section) => section.items.length > 0);

  const handleLogout = () => {
    dispatch(logout());
    onCloseMobile?.();
    navigate("/");
  };

  return (
    <div className="flex h-full flex-col text-[var(--sidebar-text)]">
      <div className={`relative flex h-[88px] shrink-0 items-center border-b border-[var(--sidebar-border)] px-4 ${collapsed ? "justify-center" : "gap-3"}`}>
        <Link
          to={isPortalUser ? "/portal/dashboard" : "/dashboard"}
          onClick={onCloseMobile}
          className={`flex min-w-0 items-center ${collapsed ? "justify-center" : "gap-3"}`}
          aria-label={`${schoolName} dashboard`}
        >
          <img
            className="h-10 w-10 shrink-0 object-contain"
            src={schoolLogo}
            alt=""
          />
          {!collapsed && (
            <div className="min-w-0 flex-1 pr-1">
              <p className="whitespace-normal font-heading text-[15px] font-semibold leading-[1.2] text-[var(--sidebar-text)]">
                {schoolName}
              </p>
              <p className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-[var(--sidebar-muted)]">
                School Management
              </p>
            </div>
          )}
        </Link>
        <IconButton
          icon={<FiX aria-hidden="true" />}
          aria-label="Close navigation"
          size="sm"
          onClick={onCloseMobile}
          className="icon-button--on-dark ml-auto lg:hidden"
        />
      </div>
      <nav className={`min-h-0 flex-1 overflow-y-auto px-3 py-3 ${styles.sidebarScroll}`} aria-label="Main navigation">
        {sections.map((section) => (
          <section key={section.title} className="mb-4 last:mb-0">
            {!collapsed && (
              <h2 className="mb-1.5 px-3 pt-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--sidebar-muted)]">
                {section.title}
              </h2>
            )}
            <ul className="space-y-1">
              {section.items.map((item) => {
                const isActive = location.pathname === item.path ||
                  (["/students", "/teachers"].includes(item.path) && location.pathname.startsWith(`${item.path}/`));
                return (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      onClick={onCloseMobile}
                      title={collapsed ? item.name : undefined}
                      aria-label={collapsed ? item.name : undefined}
                      aria-current={isActive ? "page" : undefined}
                      className={`group relative flex h-10 items-center rounded-lg px-3 text-[13px] font-medium transition-colors duration-200 ${
                        isActive
                          ? "bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)]"
                          : "text-[var(--sidebar-muted)] hover:bg-[var(--sidebar-hover-bg)] hover:text-[var(--sidebar-text)]"
                      } ${collapsed ? "justify-center" : "gap-3"} focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sidebar-muted)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--sidebar-bg)]`}
                    >
                      {isActive && <span aria-hidden="true" className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-[var(--color-accent)]" />}
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center text-base" aria-hidden="true">{item.icon}</span>
                      {!collapsed && <span className="truncate">{item.name}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </nav>
      <div className={`shrink-0 border-t border-[var(--sidebar-border)] ${collapsed ? "flex flex-col items-center gap-[8px] p-2" : "p-3"}`}>
        <div className={`flex items-center rounded-card bg-[var(--sidebar-hover-bg)] ${collapsed ? "h-[48px] w-[48px] justify-center p-[4px]" : "mb-2 gap-[8px] p-[8px]"}`}>
          <img src={UserImg} alt="" className="h-[40px] w-[40px] shrink-0 rounded-full object-cover" />
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[var(--sidebar-text)]">{user?.name || "User"}</p>
              <p className="truncate text-[12px] text-[var(--sidebar-muted)]">{user?.roleName || user?.role || "School member"}</p>
            </div>
          )}
        </div>
        <div className={`flex ${collapsed ? "flex-col items-center gap-[8px]" : "h-[40px] items-center justify-between"}`}>
          <button
            type="button"
            onClick={handleLogout}
            className={`flex h-[36px] items-center justify-start rounded-[var(--radius-control)] bg-transparent text-sm font-medium text-[var(--sidebar-text)] transition-colors duration-150 hover:bg-[var(--sidebar-hover-bg)] hover:text-[var(--sidebar-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sidebar-muted)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--sidebar-bg)] ${
              collapsed ? "w-[36px] px-0 justify-center" : "min-w-0 flex-1 justify-start gap-[8px] px-[8px]"
            }`}
            aria-label="Log out"
          >
            <FiLogOut aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
            {!collapsed && <span>Log out</span>}
          </button>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className="hidden h-[36px] w-[36px] items-center justify-center rounded-[var(--radius-control)] bg-transparent text-[var(--sidebar-muted)] transition-colors duration-150 hover:bg-[var(--sidebar-hover-bg)] hover:text-[var(--sidebar-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sidebar-muted)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--sidebar-bg)] lg:flex"
          >
            <FiChevronLeft
              aria-hidden="true"
              className={`h-[18px] w-[18px] transition-transform duration-200 ${collapsed ? "rotate-180" : ""}`}
            />
          </button>
        </div>
      </div>
    </div>
  );
}
