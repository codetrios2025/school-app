import React from "react";

export default function PremiumCard({ children, className = "", ...props }) {
  return (
    <section
      className={`rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-card transition-shadow duration-200 sm:p-6 ${className}`}
      {...props}
    >
      {children}
    </section>
  );
}
