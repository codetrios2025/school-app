import React from "react";

export default function SkeletonLoader({
  className = "",
  width,
  height,
  rows = 1,
  rounded = "rounded-md",
  ariaHidden = false,
}) {
  const style = {
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
  };

  return (
    <div
      role={ariaHidden ? undefined : "status"}
      aria-label={ariaHidden ? undefined : "Loading content"}
      aria-live={ariaHidden ? undefined : "polite"}
      aria-hidden={ariaHidden || undefined}
      className="space-y-3"
    >
      {Array.from({ length: Math.max(1, rows) }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={`block animate-pulse bg-neutral-200 dark:bg-neutral-700 ${rounded} ${className}`}
          style={style}
        />
      ))}
    </div>
  );
}
