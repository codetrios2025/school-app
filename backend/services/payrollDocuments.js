const fs = require("node:fs");
const path = require("node:path");
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");
const { createZip } = require("../utils/zipArchive");
const { uploadDirectory: schoolAssetDirectory } = require("../middleware/schoolLogoUpload");

const wordsUnderThousand = (number) => {
  const ones = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  if (number < 20) return ones[number];
  if (number < 100) return `${tens[Math.floor(number / 10)]}${number % 10 ? ` ${ones[number % 10]}` : ""}`;
  return `${ones[Math.floor(number / 100)]} Hundred${number % 100 ? ` ${wordsUnderThousand(number % 100)}` : ""}`;
};

const integerWords = (number) => {
  if (!Number.isSafeInteger(number) || number < 0) throw new RangeError("Amount must be a non-negative integer");
  if (number < 1000) return wordsUnderThousand(number);
  const groups = [
    [10000000, "Crore"],
    [100000, "Lakh"],
    [1000, "Thousand"],
  ];
  let remainder = number;
  const parts = [];
  groups.forEach(([size, label]) => {
    const count = Math.floor(remainder / size);
    if (count) {
      parts.push(`${wordsUnderThousand(count)} ${label}`);
      remainder %= size;
    }
  });
  if (remainder) parts.push(wordsUnderThousand(remainder));
  return parts.join(" ");
};

const moneyText = (paise) => {
  const amount = Number(paise || 0);
  if (!Number.isSafeInteger(amount)) throw new RangeError("Pay amount must be a whole number of paise");
  const rupees = Math.floor(Math.abs(amount) / 100);
  const cents = Math.abs(amount) % 100;
  return `${amount < 0 ? "-" : ""}INR ${rupees.toLocaleString("en-IN")}.${String(cents).padStart(2, "0")}`;
};

const assetPath = (file) => {
  const filename = path.basename(String(file?.filename || ""));
  if (!filename) return "";
  const resolved = path.join(schoolAssetDirectory, filename);
  return fs.existsSync(resolved) ? resolved : "";
};

const pdfBuffer = (document) => new Promise((resolve, reject) => {
  const chunks = [];
  document.on("data", (chunk) => chunks.push(chunk));
  document.on("end", () => resolve(Buffer.concat(chunks)));
  document.on("error", reject);
  document.end();
});

const drawAmountList = (document, title, rows) => {
  document.moveDown(0.7).font("Helvetica-Bold").fontSize(11).text(title);
  if (!rows.length) {
    document.font("Helvetica").fontSize(9).fillColor("#555555").text("None");
    return;
  }
  rows.forEach((row) => {
    document.font("Helvetica").fontSize(9).fillColor("#222222")
      .text(row.name || row.type || "Item", { continued: true })
      .text(moneyText(row.amountPaise), { align: "right" });
    if (row.reason) document.fontSize(8).fillColor("#555555").text(row.reason);
  });
};

const createPayslipPdf = async (run, employee, schoolSettings) => {
  const document = new PDFDocument({ size: "A4", margin: 48, compress: false });
  const logo = assetPath(schoolSettings.logo);
  const signature = assetPath(schoolSettings.signature);
  const qr = await QRCode.toDataURL(`PAYSLIP:${run._id}:${employee.employeeId}:${run.month}`, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 96,
  });
  if (logo) {
    try {
      document.image(logo, 48, 42, { fit: [54, 54] });
    } catch {
      // Optional school branding must not make an otherwise valid payslip unavailable.
    }
  }
  document.font("Helvetica-Bold").fontSize(17).fillColor("#111111")
    .text(schoolSettings.schoolName || "School", logo ? 112 : 48, 46, { width: 350 });
  document.font("Helvetica").fontSize(9).fillColor("#444444")
    .text([schoolSettings.address, schoolSettings.city, schoolSettings.state, schoolSettings.postalCode].filter(Boolean).join(", "), logo ? 112 : 48, 70, { width: 350 });
  document.moveDown(3);
  document.moveTo(48, 116).lineTo(547, 116).stroke("#9ca3af");
  document.font("Helvetica-Bold").fontSize(14).fillColor("#111111").text(`Payslip - ${run.month}`, 48, 130);
  document.font("Helvetica").fontSize(10).fillColor("#222222")
    .text(`Employee: ${employee.name}`, 48, 160)
    .text(`Employee ID: ${employee.employeeCode || "-"}`, 48, 177)
    .text(`Designation: ${employee.designation || "-"}`, 48, 194)
    .text(`Department: ${employee.department || "-"}`, 48, 211)
    .text(`Bank account: ${employee.bankAccount?.number ? `****${String(employee.bankAccount.number).slice(-4)}` : "Not provided"}`, 48, 228)
    .text(`Paid days: ${employee.paidDayHalfUnits / 2}`, 310, 160)
    .text(`LOP days: ${employee.lopDayHalfUnits / 2}`, 310, 177);
  drawAmountList(document, "Earnings", employee.earnings || []);
  drawAmountList(document, "Deductions", employee.deductions || []);
  document.moveDown(0.6).font("Helvetica-Bold").fontSize(12).fillColor("#111111")
    .text("Net pay", { continued: true })
    .text(moneyText(employee.netPaise), { align: "right" });
  const words = integerWords(Math.floor(Math.abs(employee.netPaise) / 100));
  const paise = Math.abs(employee.netPaise) % 100;
  document.moveDown(0.3).font("Helvetica").fontSize(9).fillColor("#333333")
    .text(`In words: ${employee.netPaise < 0 ? "Minus " : ""}${words} Rupees${paise ? ` and ${integerWords(paise)} Paise` : ""} Only`);
  document.moveDown(0.6).font("Helvetica").fontSize(8).fillColor("#555555")
    .text(`Employer contributions (not deducted from net pay): ${(employee.employerContributions || []).map((item) => `${item.name}: ${moneyText(item.amountPaise)}`).join("; ") || "None"}`);
  if (signature) {
    try {
      document.image(signature, 440, 640, { fit: [80, 36] });
    } catch {
      // Optional school branding must not make an otherwise valid payslip unavailable.
    }
  }
  document.moveTo(430, 682).lineTo(535, 682).stroke("#9ca3af");
  document.font("Helvetica").fontSize(8).fillColor("#555555")
    .text("Authorized signature", 430, 687, { width: 110, align: "center" })
    .text("Computer generated payslip", 48, 760, { align: "center", width: 499 });
  document.image(qr, 500, 48, { fit: [42, 42] });
  return pdfBuffer(document);
};

const createPayslipZip = async (run, schoolSettings) => {
  const entries = [];
  for (const employee of run.employees || []) {
    const pdf = await createPayslipPdf(run, employee, schoolSettings);
    const code = String(employee.employeeCode || employee.employeeId).replace(/[^a-zA-Z0-9_-]/g, "_");
    entries.push({ name: `payslip-${run.month}-${code}.pdf`, content: pdf });
  }
  if (!entries.length) throw new Error("No payslips are available for this payroll run");
  return createZip(entries);
};

module.exports = {
  createPayslipPdf,
  createPayslipZip,
  integerWords,
  moneyText,
};
