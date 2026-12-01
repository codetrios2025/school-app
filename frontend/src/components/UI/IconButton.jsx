export default function IconButton({
  icon,
  "aria-label": ariaLabel,
  variant = "default",
  size = "md",
  onClick,
  disabled = false,
  badge,
  className = "",
  type = "button",
  "aria-controls": ariaControls,
  "aria-expanded": ariaExpanded,
  "aria-haspopup": ariaHaspopup,
  "aria-pressed": ariaPressed,
}) {
  const hasBadge = badge !== undefined && badge !== null && badge !== false && badge !== 0;

  if (!ariaLabel) {
    throw new Error("IconButton requires an accessible label.");
  }

  return (
    <button
      type={type}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className={`icon-button icon-button--${variant} icon-button--${size} ${className}`}
      aria-controls={ariaControls}
      aria-expanded={ariaExpanded}
      aria-haspopup={ariaHaspopup}
      aria-pressed={ariaPressed}
    >
      {icon}
      {hasBadge && (
        <span className="icon-button__badge" aria-hidden="true">
          {typeof badge === "number" && badge > 99 ? "99+" : badge}
        </span>
      )}
    </button>
  );
}
