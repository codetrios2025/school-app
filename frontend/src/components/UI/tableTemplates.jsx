import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiEdit2, FiEye, FiMoreHorizontal, FiTrash2 } from "react-icons/fi";
import IconButton from "./IconButton";
import StatusBadgePrimitive from "./StatusBadge";

export function PersonCell({ name, subtext, image, className = "" }) {
  const initials = String(name || "?").trim().charAt(0).toUpperCase() || "?";

  return (
    <div className={`flex min-w-0 items-center gap-3 ${className}`}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--color-accent-soft)] text-sm font-semibold text-[var(--color-primary)]">
        {image ? <img src={image} alt="" className="h-full w-full object-cover" /> : initials}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-table-cell font-medium text-[var(--color-text)]">{name || "—"}</span>
        {subtext && <span className="mt-0.5 block truncate text-muted-copy text-muted">{subtext}</span>}
      </span>
    </div>
  );
}

const statusTones = {
  active: "success",
  trial: "warning",
  past_due: "danger",
  suspended: "danger",
  cancelled: "danger",
  expired: "danger",
  present: "success",
  paid: "success",
  inactive: "danger",
  absent: "danger",
  overdue: "danger",
  late: "warning",
  pending: "warning",
  partial: "warning",
};

export function StatusBadge({ status }) {
  const label = String(status || "Unknown");
  const tone = statusTones[label.toLowerCase()] || "neutral";

  return <StatusBadgePrimitive tone={tone}>{label}</StatusBadgePrimitive>;
}

export function CurrencyCell({ value, currency = "INR", className = "" }) {
  const amount = Number(value);
  const formatted = value !== null && value !== undefined && value !== "" && Number.isFinite(amount)
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency,
        maximumFractionDigits: 2,
      }).format(amount)
    : "—";

  return <span className={`block text-right tabular-nums text-table-cell text-[var(--color-text)] ${className}`}>{formatted}</span>;
}

export function DateCell({ value, className = "" }) {
  if (!value) return <span className={`text-table-cell text-muted ${className}`}>—</span>;

  const dateValue = value instanceof Date
    ? value
    : new Date(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  if (Number.isNaN(dateValue.getTime())) return <span className={`text-table-cell text-muted ${className}`}>—</span>;

  return (
    <time dateTime={dateValue.toISOString()} className={`text-table-cell tabular-nums text-[var(--color-text)] ${className}`}>
      {new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(dateValue)}
    </time>
  );
}

export function ActionCell({
  rowData,
  rowLabel = "record",
  onView,
  onEdit,
  onDeleteRequest,
  moreActions = [],
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState(null);
  const menuRef = useRef(null);
  const menuContentRef = useRef(null);
  const hasMoreActions = moreActions.length > 0;

  const toggleMenu = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }

    const button = menuRef.current?.querySelector("button");
    const rect = button?.getBoundingClientRect();
    if (!rect) return;
    setMenuPosition({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
    setMenuOpen(true);
  };

  useEffect(() => {
    if (!menuOpen) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!menuRef.current?.contains(event.target) && !menuContentRef.current?.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    const closeOnViewportChange = () => setMenuOpen(false);

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", closeOnViewportChange);
    window.addEventListener("scroll", closeOnViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", closeOnViewportChange);
      window.removeEventListener("scroll", closeOnViewportChange, true);
    };
  }, [menuOpen]);

  return (
    <div className="premium-row-actions">
      {onView && (
        <IconButton
          icon={<FiEye aria-hidden="true" />}
          aria-label={`View ${rowLabel}`}
          size="sm"
          onClick={() => onView(rowData)}
        />
      )}
      {onEdit && (
        <IconButton
          icon={<FiEdit2 aria-hidden="true" />}
          aria-label={`Edit ${rowLabel}`}
          variant="primary"
          size="sm"
          onClick={() => onEdit(rowData)}
        />
      )}
      {onDeleteRequest && (
        <IconButton
          icon={<FiTrash2 aria-hidden="true" />}
          aria-label={`Delete ${rowLabel}`}
          variant="danger"
          size="sm"
          onClick={() => onDeleteRequest(rowData)}
        />
      )}
      {hasMoreActions && (
        <div ref={menuRef} className="premium-more-actions relative">
          <IconButton
            icon={<FiMoreHorizontal aria-hidden="true" />}
            aria-label={`More actions for ${rowLabel}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            size="sm"
            onClick={toggleMenu}
          />
          {menuOpen && menuPosition && createPortal(
            <div
              ref={menuContentRef}
              className="premium-action-menu"
              role="menu"
              style={{ top: menuPosition.top, right: menuPosition.right }}
            >
              {moreActions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  role="menuitem"
                  disabled={action.disabled}
                  onClick={() => {
                    setMenuOpen(false);
                    action.onSelect(rowData);
                  }}
                  className="premium-action-menu-item flex min-h-10 w-full items-center rounded-lg px-3 text-left text-sm text-[var(--color-text)] transition hover:bg-[var(--color-app-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {action.label}
                </button>
              ))}
            </div>,
            document.body,
          )}
        </div>
      )}
    </div>
  );
}
