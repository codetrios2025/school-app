const assert = require("node:assert/strict");
const test = require("node:test");
const { verifyEmailConfiguration } = require("../utils/sendEmail");

test("SMTP verification identifies missing settings without connecting", async () => {
  const keys = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  keys.forEach((key) => delete process.env[key]);

  try {
    await assert.rejects(
      verifyEmailConfiguration(),
      /SMTP configuration is incomplete: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM/,
    );
  } finally {
    keys.forEach((key) => {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    });
  }
});
