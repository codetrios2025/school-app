import React from "react";

export default function Tabs({ tabs, value, onChange, className = "" }) {
  return (
    <div className={`flex gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950 ${className}`} role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={value === tab.value}
          onClick={() => onChange(tab.value)}
          className={`whitespace-nowrap rounded-md px-3 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${value === tab.value ? "bg-white text-primary-700 shadow-sm dark:bg-slate-800 dark:text-primary-100" : "text-slate-500 hover:text-slate-800 dark:text-slate-400"}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
