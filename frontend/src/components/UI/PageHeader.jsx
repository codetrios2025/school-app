import React from "react";
import { Link } from "react-router-dom";

export default function PageHeader({
  title,
  description,
  subtitle,
  breadcrumbs = [],
  actions,
  className = "",
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-3 md:flex-row md:items-end md:justify-between ${className}`}>
      <div className="min-w-0 flex-1">
        {breadcrumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="mb-2 flex flex-wrap items-center gap-1.5 text-muted-copy text-muted">
            {breadcrumbs.map((item, index) => {
              const label = typeof item === "string" ? item : item.label;
              const to = typeof item === "string" ? undefined : item.to;
              const isCurrent = index === breadcrumbs.length - 1;

              return (
                <React.Fragment key={`${label}-${index}`}>
                  {index > 0 && <span aria-hidden="true">/</span>}
                  {to && !isCurrent ? (
                    <Link className="truncate transition-colors hover:text-primary-700" to={to}>{label}</Link>
                  ) : (
                    <span aria-current={isCurrent ? "page" : undefined} className={`truncate ${isCurrent ? "font-medium text-neutral-700 dark:text-neutral-200" : ""}`}>{label}</span>
                  )}
                </React.Fragment>
              );
            })}
          </nav>
        )}
        <h1 className="premium-heading text-page-title truncate font-bold leading-tight text-[var(--color-text)]">{title}</h1>
        {(description || subtitle) && <p className="mt-1.5 max-w-3xl text-muted-copy leading-6 text-muted">{description || subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
