import { useEffect } from "react";
import {
  FiAlertTriangle,
  FiCheckCircle,
  FiInfo,
  FiLoader,
  FiX,
  FiXCircle,
} from "react-icons/fi";

const iconByType = {
  success: FiCheckCircle,
  error: FiXCircle,
  warning: FiAlertTriangle,
  info: FiInfo,
  loading: FiLoader,
};

export default function AppToast({
  type,
  title,
  message,
  visible,
  onDismiss,
  onClose,
}) {
  const Icon = iconByType[type];

  useEffect(() => {
    if (!visible) onDismiss();
  }, [onDismiss, visible]);

  return (
    <article
      className={`app-toast app-toast--${type} ${visible ? "app-toast--enter" : "app-toast--exit"}`}
      role={type === "error" ? "alert" : "status"}
      aria-live={type === "error" ? "assertive" : "polite"}
    >
      <span className="app-toast__icon" aria-hidden="true">
        <Icon className={type === "loading" ? "app-toast__spinner" : ""} />
      </span>
      <span className="app-toast__content">
        <span className="app-toast__title">{title}</span>
        <span className="app-toast__message">{message}</span>
      </span>
      <button
        type="button"
        className="app-toast__close"
        aria-label="Dismiss notification"
        onClick={onClose}
      >
        <FiX aria-hidden="true" />
      </button>
    </article>
  );
}
