const nodemailer = require("nodemailer");
const twilio = require("twilio");
const CommunicationProviderSettings = require("../models/CommunicationProviderSettings");
const { decryptSecret } = require("../utils/communicationEncryption");
const { sendEmail } = require("../utils/sendEmail");

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}[character]));

const getProviderSettings = async ({ organizationId, branchId }) =>
  CommunicationProviderSettings.findOne({ organizationId, branchId: branchId || null })
    .select("+smtpPasswordEncrypted +smsAccountSidEncrypted +smsAuthTokenEncrypted")
    .lean();

const sendWithProvider = async ({ channel, to, subject, body, organizationId, branchId }) => {
  if (!["email", "sms", "whatsapp"].includes(channel)) {
    throw new Error(`Unsupported external communication channel: ${channel}`);
  }
  if (String(process.env.COMMUNICATION_PROVIDER_MODE || "mock").toLowerCase() !== "live") {
    return { provider: "mock", providerMessageId: `mock-${Date.now()}` };
  }

  const settings = await getProviderSettings({ organizationId, branchId });
  if (channel === "email") {
    if (settings?.smtpHost && settings.smtpUsername && settings.smtpPasswordEncrypted && settings.emailFrom) {
      const password = decryptSecret(settings.smtpPasswordEncrypted);
      const transport = nodemailer.createTransport({
        host: settings.smtpHost,
        port: Number(settings.smtpPort) || 587,
        secure: Number(settings.smtpPort) === 465,
        auth: { user: settings.smtpUsername, pass: password },
      });
      const result = await transport.sendMail({
        from: { name: settings.emailFromName || "School", address: settings.emailFrom },
        to,
        subject,
        html: `<p>${escapeHtml(body).replace(/\n/g, "<br>")}</p>`,
      });
      return { provider: "organization-email", providerMessageId: result.messageId || "" };
    }
    if (["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"].every((key) => process.env[key])) {
      const result = await sendEmail({
        to,
        subject,
        html: `<p>${escapeHtml(body).replace(/\n/g, "<br>")}</p>`,
        fromName: settings?.emailFromName || "School",
      });
      return { provider: "platform-email", providerMessageId: result.messageId || "" };
    }
    return { provider: "mock", unavailable: true, reason: "Email provider is not configured" };
  }

  const accountSid = settings?.smsAccountSidEncrypted
    ? decryptSecret(settings.smsAccountSidEncrypted)
    : process.env.TWILIO_ACCOUNT_SID;
  const authToken = settings?.smsAuthTokenEncrypted
    ? decryptSecret(settings.smsAuthTokenEncrypted)
    : process.env.TWILIO_AUTH_TOKEN;
  const from = channel === "whatsapp"
    ? settings?.whatsappFrom || process.env.TWILIO_WHATSAPP_NUMBER
    : settings?.smsSenderId || process.env.TWILIO_SMS_NUMBER;
  if (!accountSid || !authToken || !from) {
    return { provider: "mock", unavailable: true, reason: `${channel} provider is not configured` };
  }
  const result = await twilio(accountSid, authToken).messages.create({
    from: channel === "whatsapp" ? `whatsapp:${from}` : from,
    to: channel === "whatsapp" ? `whatsapp:${to}` : to,
    body,
  });
  return { provider: "twilio", providerMessageId: result.sid || "" };
};

module.exports = { getProviderSettings, sendWithProvider };
