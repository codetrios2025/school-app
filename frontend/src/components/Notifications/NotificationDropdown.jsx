import { useCallback, useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  FiAward,
  FiBell,
  FiBookOpen,
  FiCalendar,
  FiDollarSign,
  FiFileText,
  FiLifeBuoy,
  FiSettings,
} from "react-icons/fi";
import IconButton from "../UI/IconButton";
import { setCount, setNotifications } from "../../features/notification/notificationSlice";
import API from "../../services/api";
import { notify } from "../../utils/toast.jsx";

const categoryIcons = {
  announcement: FiBell,
  fees: FiDollarSign,
  exam: FiAward,
  assignment: FiFileText,
  attendance: FiCalendar,
  support: FiLifeBuoy,
  plan_request: FiBookOpen,
  system: FiSettings,
};

const timeAgo = (value) => {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "";
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const unit = Math.abs(seconds) < 60
    ? ["second", 1]
    : Math.abs(seconds) < 3600
      ? ["minute", 60]
      : Math.abs(seconds) < 86400
        ? ["hour", 3600]
        : ["day", 86400];
  return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })
    .format(Math.round(seconds / unit[1]), unit[0]);
};

export default function NotificationDropdown({ onNavigate }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const notifications = useSelector((state) => state.notification.list);
  const unreadCount = useSelector((state) => state.notification.count);
  const user = useSelector((state) => state.auth.user);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  const inboxPath = user?.userType === "platform"
    ? "/platform/notifications"
    : "/notification-inbox";

  const loadNotifications = useCallback(async () => {
    try {
      const response = await API.get("/notifications/my");
      dispatch(setNotifications(response.data.data || []));
      dispatch(setCount(response.data.unreadCount || 0));
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to load notifications");
    } finally {
      setLoading(false);
    }
  }, [dispatch]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, user?.id]);

  const markAllAsRead = async () => {
    setUpdating(true);
    try {
      await API.put("/notifications/my/read-all");
      await loadNotifications();
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to mark notifications as read");
    } finally {
      setUpdating(false);
    }
  };

  const openNotification = async (notification) => {
    if (!notification.isRead) {
      setUpdating(true);
      try {
        await API.put(`/notifications/my/${notification._id}/read`);
        dispatch(setNotifications(notifications.map((item) =>
          item._id === notification._id ? { ...item, isRead: true } : item)));
        dispatch(setCount(Math.max(0, unreadCount - 1)));
      } catch (error) {
        notify.error(error.response?.data?.message || "Unable to mark notification as read");
        setUpdating(false);
        return;
      }
      setUpdating(false);
    }
    onNavigate?.();
    const link = notification.link?.startsWith("/") ? notification.link : inboxPath;
    navigate(link || inboxPath);
  };

  return (
    <section
      role="dialog"
      aria-label="Notifications"
      className="absolute right-0 top-full z-[1300] mt-3 w-[min(26rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] text-left shadow-dropdown"
    >
      <header className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
        <div>
          <h2 className="font-semibold text-[var(--color-text)]">Notifications</h2>
          <p className="text-xs text-muted">{unreadCount ? `${unreadCount} unread` : "You're all caught up"}</p>
        </div>
        <button
          type="button"
          disabled={updating || unreadCount === 0}
          onClick={markAllAsRead}
          className="text-xs font-semibold text-[var(--color-primary)] hover:underline disabled:cursor-not-allowed disabled:opacity-40"
        >
          Mark all as read
        </button>
      </header>

      <div className="max-h-[min(65vh,30rem)] overflow-y-auto">
        {loading ? (
          <p className="px-4 py-10 text-center text-sm text-muted" role="status">Loading notifications…</p>
        ) : notifications.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <FiBell className="mx-auto text-2xl text-muted" aria-hidden="true" />
            <p className="mt-2 text-sm text-muted">You are all caught up.</p>
          </div>
        ) : notifications.slice(0, 10).map((notification) => {
          const Icon = categoryIcons[notification.category] || FiBell;
          return (
            <button
              key={notification._id}
              type="button"
              disabled={updating}
              onClick={() => openNotification(notification)}
              className={`flex w-full items-start gap-3 border-b border-[var(--color-border)] px-4 py-3 text-left transition-colors hover:bg-[var(--color-app-bg)] disabled:cursor-wait ${
                notification.isRead ? "" : "bg-[var(--color-accent-soft)]/40"
              }`}
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-app-bg)] text-[var(--color-primary)]">
                <Icon aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--color-text)]">{notification.title}</span>
                  {!notification.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--color-primary)]" aria-label="Unread" />}
                </span>
                <span className="mt-1 block line-clamp-2 whitespace-pre-wrap text-sm text-muted">{notification.message}</span>
                <time className="mt-2 block text-xs text-muted" dateTime={notification.createdAt}>
                  {timeAgo(notification.createdAt)}
                </time>
              </span>
            </button>
          );
        })}
      </div>

      <footer className="border-t border-[var(--color-border)] px-4 py-3 text-center">
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            navigate(inboxPath);
          }}
          className="text-sm font-semibold text-[var(--color-primary)] hover:underline"
        >
          View all
        </button>
      </footer>
    </section>
  );
}
