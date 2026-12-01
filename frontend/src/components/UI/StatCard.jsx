import React from "react";
import SkeletonLoader from "./SkeletonLoader";

export default function StatCard({
  label,
  value,
  icon,
  trend,
  detail,
  loading = false,
  className = "",
}) {
  return (
    <article className={`flex min-h-[120px] items-center rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-card transition-transform duration-200 hover:-translate-y-0.5 sm:p-6 ${className}`}>
      <div className="w-full">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-muted-copy font-medium text-muted">{label}</p>
            {loading ? (
              <SkeletonLoader ariaHidden className="mt-2 h-7 w-16" />
            ) : (
              <p className="premium-heading text-stat-number mt-2 truncate font-bold tabular-nums text-[var(--color-text)]">{value}</p>
            )}
          </div>
          {icon && <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-base text-[var(--color-accent)]">{icon}</span>}
        </div>
        {(trend || detail) && (
          <p className="mt-3 flex flex-wrap items-center gap-1.5 text-muted-copy text-muted">
            {trend && <span className="font-semibold text-success">{trend}</span>}
            {detail && <span>{detail}</span>}
          </p>
        )}
      </div>
    </article>
  );
}
