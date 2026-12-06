import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { FaCheck, FaRegBell } from "react-icons/fa";
import { setCount } from "../features/notification/notificationSlice";
import API from "../services/api";
import { notify } from "../utils/toast.jsx";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Badge from "../components/ui/Badge";
import EmptyState from "../components/ui/EmptyState";
import { Skeleton } from "../components/ui/Skeleton";
import PageHeader from "../components/UI/PageHeader";

export default function NotificationInbox({ platform = false }) {
  const dispatch = useDispatch();
  const user = useSelector((state) => state.auth.user);
  const unreadCount = useSelector((state) => state.notification.count);
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);

  useEffect(() => {
    let active = true;
    API.get("/notifications/my", { params: { page, limit: 20 } })
      .then((response) => {
        if (!active) return;
        setNotifications(response.data.data || []);
        setTotalPages(response.data.totalPages || 1);
        dispatch(setCount(response.data.unreadCount || 0));
      })
      .catch((error) => { if (active) notify.error(error.response?.data?.message || "Unable to load your notifications"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [dispatch, page, refreshVersion, user?.id, user?.userType]);

  const isRead = (notification) => Boolean(notification.isRead);
  const markAsRead = async (id) => {
    setUpdating(true);
    try {
      await API.put(`/notifications/my/${id}/read`);
      setRefreshVersion((current) => current + 1);
      return true;
    }
    catch (error) {
      notify.error(error.response?.data?.message || "Unable to mark notification as read");
      return false;
    }
    finally { setUpdating(false); }
  };
  const markAllAsRead = async () => {
    setUpdating(true);
    try {
      await notify.promise(
        API.put("/notifications/my/read-all"),
        {
          loading: "Updating notifications...",
          success: "All notifications marked as read",
          error: (requestError) => requestError.response?.data?.message || "Unable to mark notifications as read",
        },
      );
      setRefreshVersion((current) => current + 1);
    }
    catch (error) { notify.error(error.response?.data?.message || "Unable to mark notifications as read"); }
    finally { setUpdating(false); }
  };
  const openNotification = async (notification) => {
    if (!notification.isRead && !(await markAsRead(notification._id))) return;
    const inboxPath = platform
      ? "/platform/notifications"
      : "/notification-inbox";
    navigate(notification.link?.startsWith("/") ? notification.link : inboxPath);
  };
  const dashboardPath = platform ? "/platform/dashboard" : "/dashboard";

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Notification inbox"
        subtitle="Important messages from your school and teachers."
        breadcrumbs={[{ label: "Dashboard", to: dashboardPath }, "Notification inbox"]}
        actions={<Button variant="outline" disabled={updating || unreadCount === 0} onClick={markAllAsRead}>Mark all as read</Button>}
      />

      <Card className="overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-5">{[1,2,3,4].map((item) => <Skeleton key={item} className="h-24 w-full" />)}</div>
        ) : notifications.length === 0 ? (
          <EmptyState icon={<FaRegBell />} title="No notifications yet" description="School and teacher messages will appear here." />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {notifications.map((notification) => {
              const read = isRead(notification);
              return (
                <article key={notification._id} className={`p-5 sm:px-6 ${read ? "" : "bg-primary-50/40 dark:bg-primary-950/20"}`}>
                  <div className="flex items-start gap-4">
                    <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${read ? "bg-slate-200 dark:bg-slate-700" : "bg-primary-500"}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div><button type="button" className="text-left font-bold text-slate-950 hover:underline dark:text-white" onClick={() => openNotification(notification)}>{notification.title}</button><p className="mt-1 text-xs text-slate-500">{notification.category?.replace("_", " ") || "School"} · {new Date(notification.createdAt).toLocaleString()}</p></div>
                        {read ? <Badge variant="neutral">Read</Badge> : <Button size="sm" variant="outline" disabled={updating} onClick={() => markAsRead(notification._id)}><FaCheck /> Mark read</Button>}
                      </div>
                      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700 dark:text-slate-300">{notification.message}</p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 dark:border-slate-800">
          <button type="button" onClick={() => navigate(dashboardPath)} className="text-sm font-semibold text-primary-700 dark:text-primary-300">Back to dashboard</button>
          <div className="flex items-center gap-2"><span className="text-xs text-slate-500">Page {page} of {totalPages}</span><Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => { setLoading(true); setPage((current) => current - 1); }}>Previous</Button><Button variant="outline" size="sm" disabled={page >= totalPages || loading} onClick={() => { setLoading(true); setPage((current) => current + 1); }}>Next</Button></div>
        </footer>
      </Card>
    </section>
  );
}
