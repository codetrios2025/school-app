const crypto = require("node:crypto");

const getKey = () => {
  const secret = String(process.env.COMMUNICATION_ENCRYPTION_KEY || "").trim();
  if (!secret) {
    throw new Error("COMMUNICATION_ENCRYPTION_KEY must be configured before saving provider secrets");
  }
  return crypto.createHash("sha256").update(secret).digest();
};

const encryptSecret = (value) => {
  if (!value) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return [iv.toString("hex"), cipher.getAuthTag().toString("hex"), ciphertext.toString("hex")].join(":");
};

const decryptSecret = (value) => {
  if (!value) return "";
  const [ivHex, tagHex, ciphertextHex] = String(value).split(":");
  if (!ivHex || !tagHex || !ciphertextHex) throw new Error("Stored provider secret has an invalid encrypted format");
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
};

module.exports = { decryptSecret, encryptSecret };
