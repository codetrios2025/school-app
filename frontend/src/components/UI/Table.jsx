import React from "react";

export function Table({ children, className = "", ...props }) {
  return (
    <div className="overflow-x-auto">
      <table className={`w-full border-collapse text-left ${className}`} {...props}>{children}</table>
    </div>
  );
}

export function TableHead({ children, className = "" }) {
  return (
    <thead className={`bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-950/40 dark:text-slate-400 ${className}`}>
      {children}
    </thead>
  );
}

export function TableBody({ children, className = "" }) {
  return <tbody className={`divide-y divide-slate-100 dark:divide-slate-800 ${className}`}>{children}</tbody>;
}

export function TableRow({ children, className = "", ...props }) {
  return (
    <tr className={`transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${className}`} {...props}>
      {children}
    </tr>
  );
}

export function TableCell({ children, header = false, className = "", ...props }) {
  const Component = header ? "th" : "td";
  return (
    <Component className={`${header ? "px-4 py-3" : "px-4 py-3.5 text-sm text-slate-700 dark:text-slate-200"} ${className}`} {...props}>
      {children}
    </Component>
  );
}
