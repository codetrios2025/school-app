export const parsePaise = (value) => {
  const text = String(value ?? "").trim();
  const match = text.match(/^(\d+)(?:\.(\d{0,2}))?$/);
  if (!match) return null;
  const paise = BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0") || "0");
  return paise <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(paise) : null;
};

export const parseRateBps = (value) => {
  const text = String(value ?? "").trim();
  const match = text.match(/^(\d+)(?:\.(\d{0,2}))?$/);
  if (!match) return null;
  const bps = BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0") || "0");
  return bps <= 10000n ? Number(bps) : null;
};

export const formatPaise = (value) => {
  const paise = Number(value || 0);
  if (!Number.isSafeInteger(paise)) return "—";
  const absolute = Math.abs(paise);
  const rupees = Math.floor(absolute / 100).toLocaleString("en-IN");
  const fraction = String(absolute % 100).padStart(2, "0");
  return `${paise < 0 ? "-" : ""}₹${rupees}.${fraction}`;
};

export const formatPercentBps = (value) =>
  `${(Number(value || 0) / 100).toFixed(2)}%`;
