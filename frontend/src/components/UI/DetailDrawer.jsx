import { useEffect } from "react";
import { Sidebar } from "primereact/sidebar";
import { FiX } from "react-icons/fi";
import Button from "./Button";
import StatusBadge from "./StatusBadge";
import "./DetailDrawer.css";

export default function DetailDrawer({
  visible,
  onHide,
  title,
  status,
  children,
  actions,
  ariaLabel = "Details",
}) {
  useEffect(() => {
    if (!visible) return undefined;
    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onHide();
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [visible, onHide]);

  return (
    <Sidebar
      visible={visible}
      onHide={onHide}
      position="right"
      modal
      blockScroll
      showCloseIcon={false}
      className="detail-drawer"
      style={{ width: "clamp(480px, 50vw, 720px)", maxWidth: "720px" }}
      header={(
        <div className="detail-drawer__header-content">
          <div className="detail-drawer__heading">
            <h2 className="truncate text-lg font-semibold text-[var(--color-text)]">{title}</h2>
            {status && <StatusBadge>{status}</StatusBadge>}
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onHide} aria-label={`Close ${ariaLabel}`}>
            <FiX aria-hidden="true" />
          </Button>
        </div>
      )}
    >
      <div className="detail-drawer__layout">
        <div className="detail-drawer__body">{children}</div>
        {actions && <div className="detail-drawer__footer">{actions}</div>}
      </div>
    </Sidebar>
  );
}
