import { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { loginSuccess, logout } from "../../features/auth/authSlice";
import { selectAcademicYear, setAcademicYears } from "../../features/academicYear/academicYearSlice";
import API from "../../services/api";
import { notify } from "../../utils/toast.jsx";
import UserImg from "../../assets/images/user.png";
import NotificationBell from "../../components/Notifications/NotificationBell";
import NotificationDropdown from "../../components/Notifications/NotificationDropdown";
import IconButton from "../../components/UI/IconButton";
import SearchInput from "../../components/ui/SearchInput";
import { FiCalendar, FiChevronDown, FiChevronLeft, FiLogOut, FiMenu, FiMoon, FiSearch, FiSettings, FiSun, FiUser, FiX } from "react-icons/fi";
import { setTheme } from "../../utils/theme";
import { hasPermission, usePermission } from "../../features/auth/permissions";
import {
  portalChildrenFailed,
  portalChildrenRequested,
  selectPortalStudent,
  setPortalChildren,
} from "../../features/portal/portalSlice";

const routeConfig = {
  "/dashboard": { title: "Dashboard", module: "dashboard", action: "view" },
  "/subjects": { title: "Subjects", module: "subjects", action: "view" },
  "/exams": { title: "Exams & Results", module: "exams", action: "view" },
  "/students": { title: "Students", module: "students", action: "view", roles: ["admin", "teacher"] },
  "/teachers": { title: "Teachers", module: "teachers", action: "view", roles: ["admin"] },
  "/classes": { title: "Classes", module: "classes", action: "view" },
  "/assignments": { title: "Assignments", module: "assignments", action: "view", roles: ["admin", "teacher"] },
  "/attendance": { title: "Attendance", module: "attendance", action: "view", roles: ["admin", "teacher"] },
  "/attendance-history": { title: "Attendance Reports", module: "attendance_reports", action: "view", roles: ["admin", "teacher"] },
  "/reports": { title: "Reports", module: "attendance_reports", action: "view", roles: ["admin", "teacher"] },
  "/my-attendance": { title: "My Attendance", module: "attendance", action: "view", roles: ["student", "parent"] },
  "/fees": { title: "Fees", module: "fees", action: "view" },
  "/notification": { title: "Notifications", module: "notifications", action: "create", roles: ["admin", "teacher"] },
  "/notification-history": { title: "Notification History", module: "notifications", action: "view", roles: ["admin", "teacher"] },
  "/notification-inbox": { title: "Notification Inbox", module: "notifications", action: "view" },
  "/school-settings": { title: "School Settings", module: "settings", action: "view" },
  "/roles": { title: "Roles & Permissions", module: "roles", action: "view" },
  "/academic-years": { title: "Academic Years", module: "academic_year", action: "view" },
  "/promotions": { title: "Student Promotion", module: "academic_year", action: "create" },
};

const platformRouteConfig = {
  "/platform/dashboard": { title: "Platform Dashboard", permission: "dashboard:view" },
  "/platform/organizations": { title: "Organizations", permission: "organizations:view" },
  "/platform/branches": { title: "Branches", permission: "branches:view" },
  "/platform/subscriptions": { title: "Subscriptions", permission: "subscriptions:view" },
  "/platform/plans": { title: "Plans & Pricing", permission: "plans:view" },
  "/platform/invoices": { title: "Payments & Invoices", permission: "invoices:view" },
  "/platform/users": { title: "Platform Users", permission: "platform_users:view" },
  "/platform/tickets": { title: "Support Tickets", permission: "support:view" },
  "/platform/modules": { title: "Module / Feature Control", permission: "modules:view" },
  "/platform/reports": { title: "Platform Reports", permission: "reports:view" },
  "/platform/audit-logs": { title: "Audit Logs", permission: "audit_logs:view" },
  "/platform/settings": { title: "System Settings", permission: "settings:view" },
};

function SearchResults({ items, onSelect }) {
  return (
    <div className="absolute left-0 right-0 top-[calc(100%+0.5rem)] z-[1300] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-1.5 shadow-dropdown">
      {items.length > 0 ? items.map((item) => (
        <button
          key={item.path}
          type="button"
          onClick={() => onSelect(item.path)}
          className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-[var(--color-text)] transition-colors hover:bg-[var(--color-app-bg)]"
        >
          {item.title}
        </button>
      )) : (
        <p className="px-3 py-2 text-sm text-muted">No matching pages</p>
      )}
    </div>
  );
}

export default function Header({ onOpenMenu, platform = false }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const userId = user?.id;
  const isPortalUser = ["parent", "student"].includes(user?.role);
  const { children: portalChildren, selectedStudentId } = useSelector((state) => state.portal);
  const { permissions, permissionsStatus } = useSelector((state) => state.auth);
  const { years, selectedYearId, refreshVersion } = useSelector((state) => state.academicYear);
  const canViewSettings = usePermission("settings", "view");
  const canViewAcademicYear = usePermission("academic_year", "view");
  const canViewBranches = usePermission("branch", "view");
  const [showNotif, setShowNotif] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showProfileDetails, setShowProfileDetails] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [branches, setBranches] = useState([]);
  const [schoolName, setSchoolName] = useState("");
  const [selectedBranchId, setSelectedBranchId] = useState(
    () => localStorage.getItem("branchId") || "",
  );
  const [theme, setThemeState] = useState(
    () => document.documentElement.classList.contains("dark") ? "dark" : "light",
  );
  const notifRef = useRef(null);
  const profileRef = useRef(null);
  const desktopSearchRef = useRef(null);
  const mobileSearchRef = useRef(null);
  const selectedAcademicYear = useMemo(
    () => years.find((year) => year._id === selectedYearId) ||
      years.find((year) => year.isCurrent) ||
      years.find((year) => new Date(year.startDate) <= new Date() && new Date(year.endDate) >= new Date()),
    [years, selectedYearId],
  );

  useEffect(() => {
    if (!userId || platform) return undefined;
    let active = true;
    const applyBranding = (branding) => {
      if (active) setSchoolName(branding?.schoolName || branding?.identityName || "");
    };
    const loadBranding = async (savedBranding) => {
      if (savedBranding) {
        applyBranding(savedBranding);
        return;
      }
      try {
        const response = await API.get(isPortalUser ? "/portal/identity" : "/school-settings/branding");
        applyBranding(response.data.data);
      } catch (error) {
        if (active) notify.error(error.response?.data?.message || "Unable to load school branding");
      }
    };
    const handleBrandingUpdated = (event) => loadBranding(event.detail);
    loadBranding();
    window.addEventListener("school-branding-updated", handleBrandingUpdated);
    return () => {
      active = false;
      window.removeEventListener("school-branding-updated", handleBrandingUpdated);
    };
  }, [isPortalUser, platform, user?.branchId, userId]);

  useEffect(() => {
    if (!userId || !canViewAcademicYear) return undefined;
    let active = true;
    API.get("/academic-years")
      .then((response) => {
        if (active) dispatch(setAcademicYears(response.data.data || []));
      })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Unable to load academic years");
      });
    return () => {
      active = false;
    };
  }, [canViewAcademicYear, dispatch, refreshVersion, userId]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    if (canViewBranches) {
      API.get("/branches/mine")
        .then((response) => {
          if (active) setBranches(response.data.data || []);
        })
        .catch((error) => {
          if (active) notify.error(error.response?.data?.message || "Unable to load branches");
        });
    }
    return () => { active = false; };
  }, [canViewBranches, userId]);

  useEffect(() => {
    if (!isPortalUser) return undefined;
    let active = true;
    dispatch(portalChildrenRequested());
    API.get("/portal/children")
      .then((response) => {
        if (active) dispatch(setPortalChildren(response.data.data || []));
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.message || "Unable to load linked students";
        dispatch(portalChildrenFailed(message));
        notify.error(message);
      });
    return () => {
      active = false;
    };
  }, [dispatch, isPortalUser, user?.id]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) setShowNotif(false);
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setShowProfile(false);
        setShowProfileDetails(false);
      }
      if (!event.target.closest("[data-global-search]")) setMobileSearchOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const handleKeyboard = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (window.matchMedia("(min-width: 768px)").matches) {
          desktopSearchRef.current?.focus();
        } else {
          setMobileSearchOpen(true);
          requestAnimationFrame(() => mobileSearchRef.current?.focus());
        }
      }
      if (event.key === "Escape") {
        setSearch("");
        setMobileSearchOpen(false);
        setShowProfile(false);
        setShowProfileDetails(false);
        setShowNotif(false);
      }
    };
    document.addEventListener("keydown", handleKeyboard);
    return () => document.removeEventListener("keydown", handleKeyboard);
  }, []);

  if (!user) return null;

  const searchItems = Object.entries(platform ? platformRouteConfig : routeConfig)
    .map(([path, item]) => ({ path, title: item.title }))
    .filter((item) => {
      const config = routeConfig[item.path];
      if (platform) {
        const platformConfig = platformRouteConfig[item.path];
        const platformPermissions = user?.permissions || [];
        return user?.role === "super_admin" ||
          platformPermissions.includes("*") ||
          platformPermissions.includes(platformConfig.permission);
      }
      return permissionsStatus === "succeeded" &&
        hasPermission(permissions, config.module, config.action, user?.moduleAvailability) &&
        (!config.roles || config.roles.includes(user.role));
    })
    .filter((item) => search.trim() && item.title.toLowerCase().includes(search.trim().toLowerCase()))
    .slice(0, 6);

  const toggleTheme = () => {
    const next = setTheme(theme === "dark" ? "light" : "dark");
    setThemeState(next);
  };

  const handleSearchSelect = (path) => {
    setSearch("");
    setMobileSearchOpen(false);
    navigate(path);
  };

  const handleLogout = () => {
    dispatch(logout());
    navigate(platform ? "/platform/login" : "/");
  };

  const handleBranchChange = async (branchId) => {
    try {
      const response = await API.post("/auth/switch-branch", { branchId });
      dispatch(loginSuccess(response.data));
      setSelectedBranchId(branchId);
      notify.success(`Switched to ${response.data.user.branches.find((branch) => String(branch._id) === branchId)?.name || "selected branch"}`);
      window.location.reload();
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to switch branches");
    }
  };

  const renderResults = () => search.trim() && (
    <SearchResults items={searchItems} onSelect={handleSearchSelect} />
  );

  return (
    <div
      role="group"
      aria-label={schoolName ? `${schoolName} header controls` : "School header controls"}
      className="flex h-full min-w-0 items-center justify-end gap-3 px-3 sm:px-5"
    >
      <IconButton
        icon={<FiMenu aria-hidden="true" />}
        aria-label="Open navigation"
        onClick={onOpenMenu}
        aria-controls="school-navigation"
        className="shrink-0 lg:hidden"
      />

      <div data-global-search className="relative hidden min-w-0 flex-1 md:block md:max-w-[420px]">
        <SearchInput
          ref={desktopSearchRef}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search pages..."
          label="Search pages"
          inputClassName="header-search-input pr-16"
        />
        <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-[var(--color-border)] bg-[var(--color-app-bg)] px-1.5 py-0.5 text-[10px] text-muted">Ctrl K</kbd>
        {renderResults()}
      </div>

      <div data-global-search className="relative md:hidden">
        <IconButton
          icon={<FiSearch className="text-base" />}
          aria-label="Search pages"
          onClick={() => setMobileSearchOpen((open) => !open)}
          aria-expanded={mobileSearchOpen}
        />
        {mobileSearchOpen && (
          <div className="absolute right-0 top-[calc(100%+0.75rem)] z-[1300] w-[min(88vw,24rem)] rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-3 shadow-dropdown">
            <div className="relative">
              <SearchInput
                ref={mobileSearchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search pages..."
                label="Search pages"
              />
              <IconButton
                icon={<FiX />}
                aria-label="Close search"
                onClick={() => {
                  setSearch("");
                  setMobileSearchOpen(false);
                }}
                className="absolute right-0 top-0"
              />
              {renderResults()}
            </div>
          </div>
        )}
      </div>

      <IconButton
        icon={theme === "dark" ? <FiSun /> : <FiMoon />}
        aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
        onClick={toggleTheme}
        className="shrink-0"
      />

      {canViewAcademicYear && selectedAcademicYear && (
        <div className="flex h-10 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] px-2">
          <label htmlFor="academic-year-switcher" className="sr-only">Academic year</label>
          <select
            id="academic-year-switcher"
            aria-label="Select academic year"
            value={selectedAcademicYear._id}
            onChange={(event) => dispatch(selectAcademicYear(event.target.value))}
            className="h-full max-w-36 bg-transparent text-xs font-semibold text-[var(--color-text)] outline-none sm:max-w-44"
          >
            {years.map((year) => (
              <option key={year._id} value={year._id}>{year.name}{year.isCurrent ? " · Current" : ""}</option>
            ))}
          </select>
          {selectedAcademicYear.status === "closed" && (
            <span className="hidden rounded-full bg-[var(--color-accent-soft)] px-2 py-1 text-[10px] font-semibold text-muted sm:inline">
              Read only
            </span>
          )}
          {canViewAcademicYear && !selectedAcademicYear && (
            <button
              type="button"
              onClick={() => navigate("/academic-years")}
              className="flex h-10 shrink-0 items-center gap-2 rounded-[var(--radius-control)] border border-warning/40 bg-warning/10 px-3 text-xs font-semibold text-[var(--color-text)] transition-colors hover:bg-warning/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
            >
              <FiCalendar aria-hidden="true" />
              <span className="hidden sm:inline">Set up academic year</span>
              <span className="sm:hidden">Academic year</span>
            </button>
          )}

        </div>
      )}
      {user.userType === "tenant" && (branches.length ? branches : user.branches || []).length > 1 && (
        <div className="flex h-10 max-w-36 shrink items-center rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] px-2 sm:max-w-52">
          <label htmlFor="branch-switcher" className="sr-only">Select branch</label>
          <select
            id="branch-switcher"
            aria-label="Select branch"
            value={user.branchId || selectedBranchId || ""}
            onChange={(event) => handleBranchChange(event.target.value)}
            className="min-w-0 bg-transparent text-xs font-semibold text-[var(--color-text)] outline-none"
          >
            {(branches.length ? branches : user.branches).map((branch) => (
              <option key={branch._id} value={branch._id}>{branch.name}</option>
            ))}
          </select>
        </div>
      )}

      {user.role === "parent" && portalChildren.length > 1 && (
        <div className="flex h-10 max-w-36 shrink items-center rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] px-2 sm:max-w-52">
          <label htmlFor="portal-child-switcher" className="sr-only">Select child</label>
          <select
            id="portal-child-switcher"
            aria-label="Select child"
            value={selectedStudentId || ""}
            onChange={(event) => dispatch(selectPortalStudent(event.target.value))}
            className="min-w-0 bg-transparent text-xs font-semibold text-[var(--color-text)] outline-none"
          >
            {portalChildren.map((child) => (
              <option key={child._id} value={child._id}>
                {child.name} · {child.className} {child.section}
              </option>
            ))}
          </select>
        </div>
      )}

      <div ref={notifRef} className="relative shrink-0">
        <NotificationBell onClick={() => setShowNotif((previous) => !previous)} />
        {showNotif && <NotificationDropdown onNavigate={() => setShowNotif(false)} />}
      </div>

      <div ref={profileRef} className="relative shrink-0">
        <button
          type="button"
          onClick={() => {
            setShowProfile((previous) => !previous);
            setShowProfileDetails(false);
          }}
          aria-label="Open profile menu"
          aria-haspopup="menu"
          aria-expanded={showProfile}
          className="header-profile-button flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] px-2 transition-colors hover:bg-[var(--color-app-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
        >
          <img src={UserImg} alt="" className="h-8 w-8 rounded-full object-cover" />
          <span className="hidden max-w-32 text-left lg:block">
            <span className="block truncate text-xs font-semibold text-[var(--color-text)]">{user.name || "User"}</span>
            <span className="block truncate text-[10px] text-muted">{user.roleName || user.role}</span>
          </span>
          <FiChevronDown className="hidden text-xs text-muted lg:block" aria-hidden="true" />
        </button>
        {showProfile && (
          <div role="menu" aria-label="Profile menu" className="absolute right-0 top-[calc(100%+0.75rem)] z-[1300] w-64 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-1.5 shadow-dropdown">
            {!showProfileDetails ? (
              <>
                <div className="flex items-center gap-3 border-b border-[var(--color-border)] px-3 py-3">
                  <img src={UserImg} alt="" className="h-10 w-10 rounded-full object-cover" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--color-text)]">{user.name || "User"}</p>
                    <p className="truncate text-xs text-muted">{user.roleName || user.role}</p>
                  </div>
                </div>
                {isPortalUser ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowProfile(false);
                      navigate("/portal/profile");
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-[var(--color-text)] transition-colors hover:bg-[var(--color-app-bg)]"
                  >
                    <FiUser aria-hidden="true" /> Profile
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setShowProfileDetails(true)}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-[var(--color-text)] transition-colors hover:bg-[var(--color-app-bg)]"
                  >
                    <FiUser aria-hidden="true" /> Profile
                  </button>
                )}
                {(platform
                  ? user.role === "super_admin" ||
                    user.permissions?.includes("*") ||
                    user.permissions?.includes("settings:view")
                  : canViewSettings) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowProfile(false);
                      navigate(platform ? "/platform/settings" : "/school-settings");
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-[var(--color-text)] transition-colors hover:bg-[var(--color-app-bg)]"
                  >
                    <FiSettings aria-hidden="true" /> Settings
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-danger transition-colors hover:bg-danger/10"
                >
                  <FiLogOut aria-hidden="true" /> Logout
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setShowProfileDetails(false)}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-[var(--color-text)] hover:bg-[var(--color-app-bg)]"
                >
                  <FiChevronLeft aria-hidden="true" /> Profile
                </button>
                <div className="border-t border-[var(--color-border)] px-3 py-3 text-sm">
                  <p className="font-semibold text-[var(--color-text)]">{user.name || "User"}</p>
                  <p className="mt-1 break-all text-xs text-muted">{user.email || "School account"}</p>
                  <p className="mt-2 text-xs text-muted">{user.roleName || user.role}</p>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
