import React from "react";

export default function SecondaryButton({ children, icon, className = "", type = "button", ...props }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-2 text-sm font-semibold text-[var(--color-text)] transition duration-200 hover:-translate-y-px hover:bg-[var(--color-app-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-55 ${className}`}
      {...props}
    >
      {icon}
      {children}
    </button>
  );
}
