import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import Logo from "../../assets/images/school-logo.png";
import UserImg from "../../assets/images/user.png";
import API from "../../services/api";
import { logout } from "../../features/auth/authSlice";
import { notification } from "../../components/UI/notification";
import IconButton from "../../components/UI/IconButton";
import {
  FiBarChart2,
  FiBookOpen,
  FiCalendar,
  FiChevronLeft,
  FiDollarSign,
  FiFileText,
  FiHome,
  FiInbox,
  FiLogOut,
  FiSettings,
  FiSend,
  FiUser,
  FiUsers,
  FiX,
} from "react-icons/fi";
import { useNavigate } from "react-router-dom";
import styles from "../DashboardLayout.module.css";

export default function Sidebar({ collapsed = false, onToggleCollapsed, onCloseMobile }) {
  const location = useLocation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const [schoolName, setSchoolName] = useState("Holy Child Public School");
  const [schoolLogo, setSchoolLogo] = useState(Logo);

  useEffect(() => {
    let active = true;
    let logoUrl = "";
    const loadSchoolIdentity = async () => {
      try {
        const response = await API.get("/school-settings");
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
              notification.error(
                error.response?.data?.message || "Unable to load school logo",
              );
            }
          }
        }
      } catch (error) {
        if (active) {
          notification.error(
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
  }, []);

  const role = user?.role;
  const sections = [
    {
      title: "Main",
      items: [{ name: "Dashboard", path: "/dashboard", icon: <FiHome />, roles: ["admin", "teacher", "student", "parent"] }],
    },
    {
      title: "Academics",
      items: [
        { name: "Classes", path: "/classes", icon: <FiBookOpen />, roles: ["admin"] },
        { name: "Subjects", path: "/subjects", icon: <FiFileText />, roles: ["admin"] },
        { name: "Assignments", path: "/assignments", icon: <FiCalendar />, roles: ["admin", "teacher"] },
        { name: "Attendance", path: "/attendance", icon: <FiCalendar />, roles: ["admin", "teacher"] },
        { name: "Attendance Reports", path: "/attendance-history", icon: <FiBarChart2 />, roles: ["admin", "teacher"] },
        { name: "My Attendance", path: "/my-attendance", icon: <FiBarChart2 />, roles: ["student", "parent"] },
        { name: "Reports", path: "/reports", icon: <FiFileText />, roles: ["admin", "teacher"] },
      ],
    },
    {
      title: "People",
      items: [
        { name: "Students", path: "/students", icon: <FiUsers />, roles: ["admin"] },
        { name: "Teachers", path: "/teachers", icon: <FiUser />, roles: ["admin"] },
      ],
    },
    {
      title: "Finance",
      items: [{ name: "Fees", path: "/fees", icon: <FiDollarSign />, roles: ["admin", "student", "parent"] }],
    },
    {
      title: "Communication",
      items: [
        { name: "Notification", path: "/notification", icon: <FiSend />, roles: ["admin", "teacher"] },
        { name: "Notification Inbox", path: "/notification-inbox", icon: <FiInbox />, roles: ["admin", "teacher", "student", "parent"] },
        { name: "Notification History", path: "/notification-history", icon: <FiFileText />, roles: ["admin", "teacher"] },
      ],
    },
    {
      title: "System",
      items: [{ name: "School Settings", path: "/school-settings", icon: <FiSettings />, roles: ["admin"] }],
    },
  ].map((section) => ({
    ...section,
    items: section.items.filter((item) => item.roles.includes(role)),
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
          to="/dashboard"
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
              <p className="truncate text-[12px] capitalize text-[var(--sidebar-muted)]">{user?.role || "School member"}</p>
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
