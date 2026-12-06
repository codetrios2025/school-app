const NAME_PATTERN = /^[\p{L} .'-]{2,60}$/u;
const ENTITY_NAME_PATTERN = /^[\p{L}\d ., &'()/_-]{2,100}$/u;
const PHONE_PATTERN = /^(?:\+91)?\d{10}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const validateName = (value, field = "Name", optional = false) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text && optional) return null;
  if (!text) return `${field} is required.`;
  if (!NAME_PATTERN.test(text)) {
    return `${field} must contain only letters, spaces, periods, apostrophes, or hyphens and be 2–60 characters.`;
  }
  return null;
};

const validateEntityName = (value, field = "Name", optional = false) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text && optional) return null;
  if (!text) return `${field} is required.`;
  if (text.length < 2 || text.length > 100) {
    return `${field} must be 2–100 characters.`;
  }
  if (!/\p{L}/u.test(text)) return `${field} must contain at least one letter.`;
  return ENTITY_NAME_PATTERN.test(text)
    ? null
    : `${field} may contain only letters, numbers, spaces, and . , & ' ( ) / - _.`;
};

const validatePhone = (value, field = "Phone", optional = false) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text && optional) return null;
  if (!text) return `${field} is required.`;
  return PHONE_PATTERN.test(text)
    ? null
    : `${field} must be 10 digits, with an optional +91 prefix.`;
};

const validateEmail = (value, field = "Email", optional = false) => {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text && optional) return null;
  if (!text) return `${field} is required.`;
  return EMAIL_PATTERN.test(text) ? null : `${field} must be a valid email address.`;
};

module.exports = {
  EMAIL_PATTERN,
  ENTITY_NAME_PATTERN,
  NAME_PATTERN,
  PHONE_PATTERN,
  validateEmail,
  validateEntityName,
  validateName,
  validatePhone,
};
