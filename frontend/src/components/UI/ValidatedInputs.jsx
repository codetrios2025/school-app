import { forwardRef, useState } from "react";
import Input from "./Input";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NAME_CHARACTER_PATTERN = /[\p{L} .'-]/u;
const ENTITY_NAME_CHARACTER_PATTERN = /[\p{L}\d ., &'()/_-]/u;

function spliceValue(currentValue, input, start, end, insert) {
  return `${currentValue.slice(0, start)}${insert}${currentValue.slice(end)}`;
}

function validateValue(value, kind, required) {
  const trimmed = value.trim();
  if (!trimmed) return required ? "This field is required." : "";
  if (kind === "name" && (trimmed.length < 2 || trimmed.length > 60)) {
    return "Name must be 2–60 characters.";
  }
  if (kind === "entityName") {
    if (trimmed.length < 2 || trimmed.length > 100) return "Name must be 2–100 characters.";
    if (!/\p{L}/u.test(trimmed)) return "Name must contain at least one letter.";
    if (![...trimmed].every((character) => ENTITY_NAME_CHARACTER_PATTERN.test(character))) {
      return "Name may contain letters, numbers, spaces, and . , & ' ( ) / - _ only.";
    }
  }
  if (kind === "phone" && !/^(?:\+91)?\d{10}$/.test(trimmed)) {
    return "Phone must be 10 digits, with an optional +91 prefix.";
  }
  if (kind === "email" && !EMAIL_PATTERN.test(trimmed)) {
    return "Enter a valid email address.";
  }
  return "";
}

function normalizeName(value) {
  return [...value].filter((character) => NAME_CHARACTER_PATTERN.test(character)).join("").slice(0, 60);
}

function normalizeEntityName(value) {
  return [...value].filter((character) => ENTITY_NAME_CHARACTER_PATTERN.test(character)).join("").slice(0, 100);
}

function normalizePhone(value) {
  const trimmed = value.trim();
  if (trimmed.startsWith("+") && "+91".startsWith(trimmed)) return trimmed;
  if (trimmed.startsWith("+") && !trimmed.startsWith("+91")) return "";
  const hasIndiaPrefix = trimmed.startsWith("+91");
  const digits = trimmed.replace(/\D/g, "").slice(hasIndiaPrefix ? 2 : 0, hasIndiaPrefix ? 12 : 10);
  return `${hasIndiaPrefix ? "+91" : ""}${digits}`;
}

const ValidatedInput = forwardRef(function ValidatedInput(
  { kind, onChange, onBlur, onInvalid, value = "", required = false, ...props },
  ref,
) {
  const [touched, setTouched] = useState(false);
  const validationError = touched ? validateValue(value, kind, required) : "";

  const emitChange = (nextValue) => {
    onChange?.({ target: { value: nextValue } });
  };
  const normalize = kind === "name"
    ? normalizeName
    : kind === "entityName"
      ? normalizeEntityName
    : kind === "phone"
      ? normalizePhone
      : (nextValue) => nextValue;

  return (
    <Input
      ref={ref}
      {...props}
      value={value}
      required={required}
      error={props.error || validationError}
      onChange={(event) => {
        const nextValue = normalize(event.target.value);
        if (nextValue !== event.target.value) emitChange(nextValue);
        else onChange?.(event);
        if (touched) setTouched(true);
      }}
      onPaste={(event) => {
        if (kind === "email") return;
        const pasted = event.clipboardData.getData("text");
        const input = event.currentTarget;
        const currentValue = input.value;
        const start = input.selectionStart ?? currentValue.length;
        const end = input.selectionEnd ?? start;
        const normalized = normalize(pasted);
        event.preventDefault();
        emitChange(normalize(spliceValue(currentValue, input, start, end, normalized)));
      }}
      onBlur={(event) => {
        setTouched(true);
        onBlur?.(event);
      }}
      onInvalid={(event) => {
        setTouched(true);
        onInvalid?.(event);
      }}
      type={kind === "email" ? "email" : "text"}
      inputMode={kind === "phone" ? "tel" : undefined}
      pattern={kind === "name"
        ? ".{2,60}"
        : kind === "entityName"
          ? "[\\p{L}0-9 ., &'()/_-]{2,100}"
        : kind === "phone"
          ? "(?:\\+91)?[0-9]{10}"
          : "[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}"}
      minLength={kind === "name" ? 2 : undefined}
      maxLength={kind === "name" ? 60 : kind === "entityName" ? 100 : kind === "phone" ? 13 : props.maxLength}
      autoComplete={kind === "email" ? "email" : props.autoComplete}
    />
  );
});

export const NameInput = forwardRef((props, ref) => (
  <ValidatedInput {...props} ref={ref} kind="name" />
));

export const EntityNameInput = forwardRef((props, ref) => (
  <ValidatedInput {...props} ref={ref} kind="entityName" />
));

export const PhoneInput = forwardRef((props, ref) => (
  <ValidatedInput {...props} ref={ref} kind="phone" />
));

export const EmailInput = forwardRef((props, ref) => (
  <ValidatedInput {...props} ref={ref} kind="email" />
));
