import React, { forwardRef, useId, useState } from "react";
import { FiAlertCircle } from "react-icons/fi";

const Input = forwardRef(function Input(
  { label, hint, error, className = "", id, type = "text", required = false, onBlur, onChange, onInvalid, ...props },
  ref,
) {
  const generatedId = useId();
  const inputId = id || props.name || generatedId;
  const [touched, setTouched] = useState(false);
  const [validationMessage, setValidationMessage] = useState("");
  const labelText = typeof label === "string" ? label.replace(/\s*\*$/, "") : label;
  const showRequired = required || (typeof label === "string" && /\*$/.test(label));
  const message = error || (touched && validationMessage);

  const validate = (target) => {
    if (target.validity.valid) {
      setValidationMessage("");
      return;
    }
    if (target.validity.valueMissing) setValidationMessage("This field is required.");
    else if (target.validity.typeMismatch) setValidationMessage("Enter a valid value.");
    else if (target.validity.rangeUnderflow || target.validity.rangeOverflow) setValidationMessage("Enter a value within the allowed range.");
    else setValidationMessage(target.validationMessage || "Check this value.");
  };

  return (
    <label className="premium-field block" htmlFor={inputId}>
      {label && (
        <span className="premium-field-label mb-1.5 block">
          {labelText}
          {showRequired && <span className="premium-required-marker" aria-hidden="true"> *</span>}
        </span>
      )}
      <input
        ref={ref}
        id={inputId}
        type={type}
        required={required || showRequired}
        aria-invalid={Boolean(message)}
        aria-describedby={message ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined}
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
      />
      {message && (
        <span id={`${inputId}-error`} className="premium-field-error mt-1.5 flex items-center gap-1">
          <FiAlertCircle aria-hidden="true" /> {message}
        </span>
      )}
      {!message && hint && (
        <span id={`${inputId}-hint`} className="premium-field-hint mt-1.5 block">
          {hint}
        </span>
      )}
    </label>
  );
});

export default Input;
