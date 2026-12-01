import React from "react";

const tones = {
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-danger/10 text-danger",
  info: "bg-info/10 text-info",
  neutral: "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200",
};

const statusTone = (status) => {
  const value = String(status ?? "").toLowerCase();
  if (/active|present|paid|success|approved|complete|completed/.test(value)) return "success";
  if (/pending|late|warning|partial|in progress/.test(value)) return "warning";
  if (/inactive|absent|overdue|failed|rejected|cancelled|canceled/.test(value)) return "danger";
  if (/info|sent|submitted|unread/.test(value)) return "info";
  return "neutral";
};

export default function StatusBadge({ children, tone, className = "" }) {
  const label = children ?? "Unknown";
  const color = tones[tone || statusTone(label)] || tones.neutral;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${color} ${className}`}>
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
