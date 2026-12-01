import React, { forwardRef, useId, useState } from "react";
import { FiAlertCircle } from "react-icons/fi";

const Select = forwardRef(function Select(
  { label, hint, error, className = "", id, children, required = false, onBlur, onChange, onInvalid, ...props },
  ref,
) {
  const generatedId = useId();
  const selectId = id || props.name || generatedId;
  const [touched, setTouched] = useState(false);
  const [validationMessage, setValidationMessage] = useState("");
  const labelText = typeof label === "string" ? label.replace(/\s*\*$/, "") : label;
  const showRequired = required || (typeof label === "string" && /\*$/.test(label));
  const message = error || (touched && validationMessage);

  const validate = (target) => {
    if (target.validity.valid) setValidationMessage("");
    else setValidationMessage(target.validity.valueMissing ? "Select an option." : target.validationMessage || "Check this value.");
  };

  return (
    <label className="premium-field block" htmlFor={selectId}>
      {label && (
        <span className="premium-field-label mb-1.5 block">
          {labelText}
          {showRequired && <span className="premium-required-marker" aria-hidden="true"> *</span>}
        </span>
      )}
      <select
        ref={ref}
        id={selectId}
        required={required || showRequired}
        aria-invalid={Boolean(message)}
        aria-describedby={message ? `${selectId}-error` : hint ? `${selectId}-hint` : undefined}
        className={`premium-form-control h-11 w-full rounded-[var(--radius-control)] border px-3.5 text-sm outline-none transition ${message ? "premium-form-control--error" : ""} ${className}`}
        {...props}
        onBlur={(event) => {
          setTouched(true);
          validate(event.currentTarget);
          onBlur?.(event);
        }}
        onChange={(event) => {
          if (touched) validate(event.currentTarget);
          onChange?.(event);
        }}
        onInvalid={(event) => {
          setTouched(true);
          validate(event.currentTarget);
          onInvalid?.(event);
        }}
      >
        {children}
      </select>
      {message && <span id={`${selectId}-error`} className="premium-field-error mt-1.5 flex items-center gap-1"><FiAlertCircle aria-hidden="true" /> {message}</span>}
      {!message && hint && <span id={`${selectId}-hint`} className="premium-field-hint mt-1.5 block">{hint}</span>}
    </label>
  );
});

export default Select;
