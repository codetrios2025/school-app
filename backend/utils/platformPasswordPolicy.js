const PASSWORD_POLICY_MESSAGE =
  "Password must be 10-72 characters and include uppercase, lowercase, a number, and a symbol.";

const isStrongPlatformPassword = (password) =>
  typeof password === "string" &&
  password.length >= 10 &&
  Buffer.byteLength(password, "utf8") <= 72 &&
  /[A-Z]/.test(password) &&
  /[a-z]/.test(password) &&
  /\d/.test(password) &&
  /[^A-Za-z0-9]/.test(password);

module.exports = { PASSWORD_POLICY_MESSAGE, isStrongPlatformPassword };
