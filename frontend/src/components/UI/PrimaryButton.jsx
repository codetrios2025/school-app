import React from "react";

export default function PrimaryButton({ children, icon, loading = false, className = "", type = "button", ...props }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--color-primary)] bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-sm transition duration-200 hover:-translate-y-px hover:border-[var(--color-primary-hover)] hover:bg-[var(--color-primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-55 ${className}`}
      {...props}
      disabled={loading || props.disabled}
    >
      {loading ? <i className="pi pi-spin pi-spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}
