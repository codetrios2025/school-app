import { useCallback, useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { FiBell } from "react-icons/fi";
import IconButton from "../UI/IconButton";
import { setCount, setNotifications } from "../../features/notification/notificationSlice";
import socket from "../../socket";
import API from "../../services/api";
import notificationSound from "../../assets/notification.mp3";
import { notify } from "../../utils/toast.jsx";

export default function NotificationBell({ onClick }) {
  const dispatch = useDispatch();
  const userId = useSelector((state) => state.auth.user?.id || state.auth.user?._id);
  const count = useSelector((state) => state.notification.count);

  const refreshNotifications = useCallback(async () => {
    const response = await API.get("/notifications/my");
    dispatch(setCount(response.data.unreadCount || 0));
    dispatch(setNotifications(response.data.data || []));
  }, [dispatch]);

  useEffect(() => {
    const load = () => refreshNotifications().catch((error) => {
      notify.error(error.response?.data?.message || "Unable to load notifications");
    });
    const intervalId = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    load();
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", load);
    };
  }, [refreshNotifications, userId]);

  useEffect(() => {
    const handleNotification = () => {
      refreshNotifications().catch((error) => {
        notify.error(error.response?.data?.message || "Unable to refresh notifications");
      });
      const audio = new Audio(notificationSound);
      audio.play().catch(() => {});
    };
    socket.on("new_notification", handleNotification);
    return () => socket.off("new_notification", handleNotification);
  }, [refreshNotifications]);

  return (
    <div className="relative">
      <IconButton
        icon={<FiBell />}
        aria-label={`Notifications${count ? `, ${count} unread` : ""}`}
        aria-haspopup="dialog"
        onClick={onClick}
        badge={count || undefined}
        className="shrink-0"
      />
    </div>
  );
}
