import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import UserImg from "../../assets/images/user.png";
import API from "../../services/api";
import { logout } from "../../features/auth/authSlice";
import { notify } from "../../utils/toast.jsx";
import IconButton from "../../components/UI/IconButton";
import {
  FiActivity,
  FiArchive,
  FiBarChart2,
  FiBookOpen,
  FiBriefcase,
  FiCalendar,
  FiCreditCard,
  FiClock,
  FiChevronLeft,
  FiDollarSign,
  FiAward,
  FiFileText,
  FiGrid,
  FiHome,
  FiInbox,
  FiLogOut,
  FiSettings,
  FiLifeBuoy,
  FiShield,
  FiSend,
  FiUser,
  FiUsers,
  FiUserPlus,
  FiX,
  FiTruck,
} from "react-icons/fi";
import { useNavigate } from "react-router-dom";
import styles from "../DashboardLayout.module.css";
import { CORE_MODULES, hasPermission } from "../../features/auth/permissions";

const EMPTY_PERMISSIONS = [];

export default function Sidebar({ collapsed = false, onToggleCollapsed, onCloseMobile, platform = false }) {
  const location = useLocation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user, permissions, permissionsStatus } = useSelector(
    (state) => state.auth,
  );
  const role = user?.role;
  const roleName = user?.roleName;
  const effectivePermissions = permissions || EMPTY_PERMISSIONS;
  const isPortalUser = ["parent", "student"].includes(user?.role);
  const [schoolName, setSchoolName] = useState("");
  const [branchName, setBranchName] = useState("");
  const [branchCount, setBranchCount] = useState(0);
  const [schoolLogo, setSchoolLogo] = useState(null);
  const [platformName, setPlatformName] = useState("");
  const [platformLogo, setPlatformLogo] = useState(null);
  const [pendingPlanRequestCount, setPendingPlanRequestCount] = useState(0);
  const [admissionsFollowUpCount, setAdmissionsFollowUpCount] = useState({ key: "", count: 0 });
  const admissionsCountKey = [user?.id, user?.organizationId, user?.branchId].join(":");
  const visibleAdmissionsFollowUpCount = admissionsFollowUpCount.key === admissionsCountKey
    ? admissionsFollowUpCount.count
    : 0;

  useEffect(() => {
    let active = true;
    let logoObjectUrl = "";
    const loadSchoolIdentity = async (savedSettings) => {
      if (platform) {
        const canReadSettings = role === "super_admin" ||
          user?.permissions?.includes("*") ||
          user?.permissions?.includes("settings:view");
        if (!canReadSettings) return;
        try {
          const response = await API.get("/platform/settings");
          if (!active) return;
          setPlatformName(response.data.data?.platformName || "Platform");
          setPlatformLogo(response.data.data?.platformLogoUrl || null);
        } catch {
          if (active) {
            setPlatformName("Platform");
            setPlatformLogo(null);
          }
        }
        return;
      }
      try {
        const response = savedSettings
          ? null
          : await API.get(isPortalUser ? "/portal/identity" : "/school-settings/branding");
        const settings = savedSettings || response.data.data || {};
        if (!active) return;
        setSchoolName(settings.schoolName || settings.identityName || "");
        setBranchName(settings.branchName || "");
        setBranchCount(Number(settings.branchCount) || 0);
        if (!settings.logoUrl) setSchoolLogo(null);
        if (settings.logoUrl) {
          if (/^https?:\/\//i.test(settings.logoUrl)) {
            setSchoolLogo(settings.logoUrl);
          } else {
            try {
              const logoResponse = await API.get(settings.logoUrl, {
                responseType: "blob",
              });
              const loadedLogoUrl = URL.createObjectURL(logoResponse.data);
              if (active) {
                if (logoObjectUrl) URL.revokeObjectURL(logoObjectUrl);
                logoObjectUrl = loadedLogoUrl;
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
    const handleBrandingUpdated = (event) => {
      loadSchoolIdentity(event.detail);
    };
    window.addEventListener("school-branding-updated", handleBrandingUpdated);
    return () => {
      active = false;
      window.removeEventListener("school-branding-updated", handleBrandingUpdated);
      if (logoObjectUrl) URL.revokeObjectURL(logoObjectUrl);
    };
  }, [isPortalUser, platform, role, user?.branchId, user?.organizationId, user?.permissions]);

  useEffect(() => {
    const title = platform ? platformName : schoolName;
    document.title = title;
  }, [platform, platformName, schoolName]);

  useEffect(() => {
    const canViewSubscriptions = role === "super_admin" ||
      user?.permissions?.includes("*") ||
      user?.permissions?.includes("subscriptions:view");
    if (!platform || !canViewSubscriptions) return undefined;

    let active = true;
    const loadPendingPlanRequestCount = async () => {
      try {
        const response = await API.get("/platform/subscriptions/plan-requests/count");
        if (active) setPendingPlanRequestCount(Number(response.data.data?.count) || 0);
      } catch (error) {
        if (active) {
          notify.error(error.response?.data?.message || "Unable to load pending plan requests");
        }
      }
    };
    const refreshCount = () => loadPendingPlanRequestCount();

    refreshCount();
    window.addEventListener("plan-requests-updated", refreshCount);
    return () => {
      active = false;
      window.removeEventListener("plan-requests-updated", refreshCount);
    };
  }, [platform, role, user?.permissions]);

  useEffect(() => {
    if (platform || isPortalUser || permissionsStatus !== "succeeded" ||
        !hasPermission(effectivePermissions, "admissions", "view", user?.moduleAvailability, roleName)) {
      return undefined;
    }
    let active = true;
    API.get("/admissions/overview")
      .then((response) => {
        if (active) {
          setAdmissionsFollowUpCount({
            key: admissionsCountKey,
            count: Number(response.data.data?.followUpsDue) || 0,
          });
        }
      })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Unable to load admissions follow-ups");
      });
    return () => { active = false; };
  }, [admissionsCountKey, effectivePermissions, isPortalUser, permissionsStatus, platform, roleName, user?.moduleAvailability]);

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
        { name: "Certificates", path: "/portal/certificates", icon: <FiAward />, module: "certificates", action: "view", roles: ["student", "parent"] },
        { name: "ID Cards", path: "/portal/id-cards", icon: <FiCreditCard />, module: "id_cards", action: "view", roles: ["student", "parent"] },
        { name: "Events & Holidays", path: "/portal/events", icon: <FiCalendar />, module: "events", action: "view" },
        { name: "My Library", path: "/portal/library", icon: <FiBookOpen />, module: "portal", action: "view" },
        { name: "My Transport", path: "/portal/transport", icon: <FiTruck />, module: "portal", action: "view" },
        { name: "Profile", path: "/portal/profile", icon: <FiUser />, module: "profile", action: "view" },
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
        { name: "Events & Holidays", path: "/events", icon: <FiCalendar />, module: "events", action: "view", roles: ["admin", "teacher"] },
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
        { name: "Staff", path: "/staff", icon: <FiBriefcase />, module: "staff", action: "view", roles: ["admin"] },
        { name: "Staff Attendance", path: "/staff-attendance", icon: <FiCalendar />, module: "staff_attendance", action: "view", roles: ["admin"] },
        { name: "Leave", path: "/leave", icon: <FiCalendar />, module: "leave", action: "view", roles: ["admin"] },
        { name: "My Library", path: "/my-library", icon: <FiBookOpen />, module: "portal", action: "view", roles: ["teacher", "staff"] },
        { name: "My Transport", path: "/my-transport", icon: <FiTruck />, module: "portal", action: "view", roles: ["teacher", "staff"] },
        { name: "Transport", path: "/transport", icon: <FiTruck />, module: "transport", action: "view" },
        { name: "Library", path: "/library", icon: <FiBookOpen />, module: "library", action: "view" },
        { name: "My HR", path: "/my-hr", icon: <FiBriefcase />, module: "leave", action: "view", roles: ["teacher", "staff"] },
        { name: "Admissions", path: "/admissions", icon: <FiUserPlus />, module: "admissions", action: "view", roles: ["admin"], badgeCount: visibleAdmissionsFollowUpCount, badgeLabel: "follow-ups due" },
        { name: "Certificates", path: "/certificates", icon: <FiAward />, module: "certificates", action: "view" },
        { name: "ID Cards", path: "/id-cards", icon: <FiCreditCard />, module: "id_cards", action: "view" },
      ],
    },
    {
      title: "Finance",
      items: [
        { name: "Fees", path: "/fees", icon: <FiDollarSign />, module: "fees", action: "view" },
        { name: "Payroll", path: "/payroll", icon: <FiDollarSign />, module: "payroll", action: "view" },
      ],
    },
    {
      title: "Communication",
      items: [
        { name: "Notification", path: "/notification", icon: <FiSend />, module: "notifications", action: "create", roles: ["admin", "teacher"] },
        { name: "Communication", path: "/communication", icon: <FiSend />, module: "communication", action: "view", roles: ["admin", "teacher"] },
        { name: "Notification Inbox", path: "/notification-inbox", icon: <FiInbox />, module: "notifications_inbox", action: "view" },
        { name: "Notification History", path: "/notification-history", icon: <FiFileText />, module: "notifications", action: "view", roles: ["admin", "teacher"] },
      ],
    },
    {
      title: "System",
      items: [
        { name: "Audit Log", path: "/audit-log", icon: <FiActivity />, module: "audit_log", action: "view" },
        { name: "Data Export & Backup", path: "/data-management", icon: <FiArchive />, module: "backup_export", action: "view" },
        { name: "School Settings", path: "/school-settings", icon: <FiSettings />, module: "school_settings", action: "view" },
        { name: "Roles & Permissions", path: "/roles", icon: <FiShield />, module: "roles", action: "view" },
        { name: "Users & Staff", path: "/users-staff", icon: <FiUsers />, module: "roles", action: "view" },
        { name: "Branches", path: "/branches", icon: <FiBookOpen />, module: "branches", action: "view" },
        { name: "My Subscription", path: "/my-subscription", icon: <FiDollarSign />, module: "my_subscription", action: "view" },
        { name: "Support Tickets", path: "/support", icon: <FiLifeBuoy />, module: "support_tickets", action: "view" },
      ],
    },
  ];
  const platformSections = [
    {
      title: "Main",
      items: [
        { name: "Platform Dashboard", path: "/platform/dashboard", icon: <FiHome />, permission: "dashboard:view" },
        { name: "Notification Inbox", path: "/platform/notifications", icon: <FiInbox />, public: true },
      ],
    },
    {
      title: "Customers",
      items: [
        { name: "Organizations", path: "/platform/organizations", icon: <FiBriefcase />, permission: "organizations:view" },
        { name: "Branches", path: "/platform/branches", icon: <FiBookOpen />, permission: "branches:view" },
      ],
    },
    {
      title: "Billing",
      items: [
        { name: "Subscriptions", path: "/platform/subscriptions", icon: <FiActivity />, permission: "subscriptions:view", badgeCount: pendingPlanRequestCount },
        { name: "Plans & Pricing", path: "/platform/plans", icon: <FiDollarSign />, permission: "plans:view" },
        { name: "Payments & Invoices", path: "/platform/invoices", icon: <FiFileText />, permission: "invoices:view" },
      ],
    },
    {
      title: "People",
      items: [{ name: "Platform Users", path: "/platform/users", icon: <FiUsers />, permission: "platform_users:view" }],
    },
    {
      title: "Support",
      items: [{ name: "Support Tickets", path: "/platform/tickets", icon: <FiLifeBuoy />, permission: "support:view" }],
    },
    {
      title: "System",
      items: [
        { name: "Module / Feature Control", path: "/platform/modules", icon: <FiGrid />, permission: "modules:view" },
        { name: "Platform Reports", path: "/platform/reports", icon: <FiBarChart2 />, permission: "reports:view" },
        { name: "Audit Logs", path: "/platform/audit-logs", icon: <FiFileText />, permission: "audit_logs:view" },
        { name: "Backups", path: "/platform/backups", icon: <FiArchive />, permission: "backups:view" },
        { name: "System Settings", path: "/platform/settings", icon: <FiSettings />, permission: "settings:view" },
      ],
    },
  ];
  const sections = (platform ? platformSections : isPortalUser ? portalSections : managementSections).map((section) => ({
    ...section,
    items: section.items.filter((item) => (
      platform
        ? item.public || role === "super_admin" || user?.permissions?.includes("*") || user?.permissions?.includes(item.permission)
        : permissionsStatus === "succeeded" &&
          ((roleName === "Org Admin" && CORE_MODULES.has(item.module)) ||
            hasPermission(effectivePermissions, item.module, item.action, user?.moduleAvailability, roleName)) &&
          (!item.roles || item.roles.includes(role))
    )),
  })).filter((section) => section.items.length > 0);

  const handleLogout = () => {
    dispatch(logout());
    onCloseMobile?.();
    navigate(platform ? "/platform/login" : "/");
  };
  const brandName = platform ? platformName || "Platform" : schoolName;
  const showBranchName = !platform && !isPortalUser && branchCount > 1 &&
    (roleName === "Org Admin" || (user?.branches || []).length > 1);
  const brandSubtitle = platform
    ? "Platform Administration"
    : showBranchName
      ? branchName
      : "School Management";
  const homePath = platform ? "/platform/dashboard" : isPortalUser ? "/portal/dashboard" : "/dashboard";

  return (
    <div className="flex h-full flex-col text-[var(--sidebar-text)]">
      <div className={`relative flex h-[88px] shrink-0 items-center border-b border-[var(--sidebar-border)] px-4 ${collapsed ? "justify-center" : "gap-3"}`}>
        <Link
          to={homePath}
          onClick={onCloseMobile}
          className={`flex min-w-0 items-center ${collapsed ? "justify-center" : "gap-3"}`}
          aria-label={`${brandName} dashboard`}
        >
          {platform ? (
            platformLogo ? (
              <img className="h-10 w-10 shrink-0 object-contain" src={platformLogo} alt="" />
            ) : (
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-card border border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-sm font-bold text-[var(--color-primary)]" aria-hidden="true">
                {brandName.slice(0, 2).toUpperCase()}
              </span>
            )
          ) : schoolLogo ? (
            <img
              className="h-10 w-10 shrink-0 object-contain"
              src={schoolLogo}
              alt=""
            />
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-card border border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-sm font-bold text-[var(--color-primary)]" aria-hidden="true">
              {brandName.slice(0, 2).toUpperCase()}
            </span>
          )}
          {!collapsed && (
            <div className="min-w-0 flex-1 pr-1">
              <p className="whitespace-normal font-heading text-[15px] font-semibold leading-[1.2] text-[var(--sidebar-text)]">
                {brandName}
              </p>
              <p className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-[var(--sidebar-muted)]">
                {brandSubtitle}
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
                const pendingLabel = `${item.badgeCount} ${item.badgeLabel || "pending plan requests"}`;
                return (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      onClick={onCloseMobile}
                      title={collapsed ? (item.badgeCount ? `${item.name}: ${pendingLabel}` : item.name) : undefined}
                      aria-label={collapsed ? (item.badgeCount ? `${item.name}, ${pendingLabel}` : item.name) : undefined}
                      aria-current={isActive ? "page" : undefined}
                      className={`group relative flex h-10 items-center rounded-lg px-3 text-[13px] font-medium transition-colors duration-200 ${
                        isActive
                          ? "bg-[var(--sidebar-active-bg)] text-[var(--sidebar-active-text)]"
                          : "text-[var(--sidebar-muted)] hover:bg-[var(--sidebar-hover-bg)] hover:text-[var(--sidebar-text)]"
                      } ${collapsed ? "justify-center" : "gap-3"} focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sidebar-muted)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--sidebar-bg)]`}
                    >
                      {isActive && <span aria-hidden="true" className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-[var(--color-accent)]" />}
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center text-base" aria-hidden="true">{item.icon}</span>
                      {!collapsed && <span className="min-w-0 flex-1 truncate">{item.name}</span>}
                      {item.badgeCount > 0 && (
                        <span
                          role="status"
                          aria-label={pendingLabel}
                          className="inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--color-accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[var(--color-accent)]"
                        >
                          {item.badgeCount}
                        </span>
                      )}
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
