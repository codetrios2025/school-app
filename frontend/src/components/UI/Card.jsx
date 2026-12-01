import React from "react";

export default function Card({ children, className = "", as: Component = "section", ...props }) {
  return React.createElement(
    Component,
    {
      className: `rounded-card border border-[var(--color-border)] bg-[var(--color-card)] shadow-card ${className}`,
      ...props,
    },
    children,
  );
}
