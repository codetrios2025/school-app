import React from "react";

const variants = {
  primary: "border border-[var(--color-primary)] bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)] focus-visible:ring-[var(--color-accent)]",
  secondary: "bg-[var(--color-accent-soft)] text-[var(--color-text)] hover:bg-[var(--color-border)] focus-visible:ring-[var(--color-accent)]",
  outline: "border border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-text)] hover:bg-[var(--color-app-bg)] focus-visible:ring-[var(--color-accent)]",
  danger: "bg-[var(--color-danger)] text-white hover:opacity-90 focus-visible:ring-[var(--color-danger)]",
  ghost: "text-[var(--color-muted)] hover:bg-[var(--color-app-bg)] focus-visible:ring-[var(--color-accent)]",
};

const sizes = {
  sm: "h-9 px-3 text-button",
  md: "h-10 px-4 text-button",
  lg: "h-12 px-5 text-button",
};

export default function Button({
  children,
  variant = "primary",
  size = "md",
  className = "",
  loading = false,
  type = "button",
  ...props
}) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-[var(--radius-control)] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-card)] disabled:pointer-events-none disabled:opacity-60 ${variants[variant]} ${sizes[size]} ${className}`}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" />
      )}
      {children}
    </button>
  );
}
