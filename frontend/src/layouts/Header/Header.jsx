import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { logout } from "../../features/auth/authSlice";
import UserImg from "../../assets/images/user.png";
import NotificationBell from "../../components/Notifications/NotificationBell";
import NotificationDropdown from "../../components/Notifications/NotificationDropdown";
import IconButton from "../../components/UI/IconButton";
import SearchInput from "../../components/ui/SearchInput";
import { FiChevronDown, FiChevronLeft, FiLogOut, FiMenu, FiMoon, FiSearch, FiSettings, FiSun, FiUser, FiX } from "react-icons/fi";
import { setTheme } from "../../utils/theme";

const routeConfig = {
  "/dashboard": { title: "Dashboard" },
  "/organization": { title: "Organization" },
  "/subjects": { title: "Subjects" },
  "/students": { title: "Students" },
  "/teachers": { title: "Teachers" },
  "/classes": { title: "Classes" },
  "/assignments": { title: "Assignments" },
  "/attendance": { title: "Attendance" },
  "/attendance-history": { title: "Attendance Reports" },
  "/reports": { title: "Reports" },
  "/my-attendance": { title: "My Attendance" },
  "/fees": { title: "Fees" },
  "/notification": { title: "Notifications" },
  "/notification-history": { title: "Notification History" },
  "/notification-inbox": { title: "Notification Inbox" },
  "/school-settings": { title: "School Settings" },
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

export default function Header({ onOpenMenu }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const [showNotif, setShowNotif] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showProfileDetails, setShowProfileDetails] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [theme, setThemeState] = useState(
    () => document.documentElement.classList.contains("dark") ? "dark" : "light",
  );
  const notifRef = useRef(null);
  const profileRef = useRef(null);
  const desktopSearchRef = useRef(null);
  const mobileSearchRef = useRef(null);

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

  const searchItems = Object.entries(routeConfig)
    .map(([path, item]) => ({ path, title: item.title }))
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
    navigate("/");
  };

  const renderResults = () => search.trim() && (
    <SearchResults items={searchItems} onSelect={handleSearchSelect} />
  );

  return (
    <div className="flex h-full min-w-0 items-center justify-end gap-3 px-3 sm:px-5">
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
            <span className="block truncate text-[10px] capitalize text-muted">{user.role}</span>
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
                    <p className="truncate text-xs capitalize text-muted">{user.role}</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setShowProfileDetails(true)}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-[var(--color-text)] transition-colors hover:bg-[var(--color-app-bg)]"
                >
                  <FiUser aria-hidden="true" /> Profile
                </button>
                {user.role === "admin" && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowProfile(false);
                      navigate("/school-settings");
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
                  <p className="mt-2 text-xs capitalize text-muted">{user.role}</p>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
