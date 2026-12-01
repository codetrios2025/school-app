import React, { forwardRef } from "react";

const SearchInput = forwardRef(function SearchInput({
  value,
  onChange,
  placeholder = "Search...",
  label = "Search",
  className = "",
  inputClassName = "",
  ...props
}, ref) {
  return (
    <label className={`relative block ${className}`}>
      <span className="sr-only">{label}</span>
      <i aria-hidden="true" className="pi pi-search pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted" />
      <input
        ref={ref}
        type="search"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        aria-label={label}
        className={`h-10 w-full rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] pl-9 pr-3 text-sm text-[var(--color-text)] outline-none transition placeholder:text-muted focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent)]/20 ${inputClassName}`}
        {...props}
      />
    </label>
  );
});

export default SearchInput;
