const nodemailer = require("nodemailer");

const smtpConfig = () => {
  const required = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"];
  const missing = required.filter((key) => !String(process.env[key] || "").trim());
  if (missing.length) {
    throw new Error(`SMTP configuration is incomplete: ${missing.join(", ")}`);
  }

  const port = Number(process.env.SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid port number");
  }

  return {
    host: process.env.SMTP_HOST.trim(),
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER.trim(),
      pass: process.env.SMTP_PASS,
    },
    from: process.env.SMTP_FROM.trim(),
  };
};

const createTransporter = (config) =>
  nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
  });

const send = async ({
  to,
  subject,
  html,
  fromName = "School App",
  attachments,
}) => {
  if (!String(to || "").trim()) {
    throw new Error("Email recipient is missing");
  }
  const config = smtpConfig();
  const transporter = createTransporter(config);
  return transporter.sendMail({
    from: { name: fromName, address: config.from },
    to,
    subject,
    html,
    ...(attachments?.length && { attachments }),
  });
};

exports.sendEmail = send;
exports.sendPasswordResetEmail = send;
exports.sendVerificationEmail = send;
exports.verifyEmailConfiguration = async () => {
  const config = smtpConfig();
  const transporter = createTransporter(config);
  await transporter.verify();
};
