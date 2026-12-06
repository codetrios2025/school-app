const wrap = (value, maxLength = 88) => {
  const text = String(value ?? "").replace(/[^\x20-\x7E]/g, "?");
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if (line && `${line} ${word}`.length > maxLength) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
};

const escapePdfText = (value) =>
  String(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

const buildInvoicePdf = (invoice, organizationName = "Organization") => {
  const dateLabel = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Not set" : date.toISOString().slice(0, 10);
  };
  const lines = [
    "EDUSMART - INVOICE",
    `Invoice: ${invoice.invoiceNumber}`,
    `Organization: ${organizationName}`,
    ...(invoice.billingName ? [`Bill to: ${invoice.billingName}`] : []),
    ...(invoice.billingEmail ? [`Billing email: ${invoice.billingEmail}`] : []),
    ...(invoice.billingPhone ? [`Billing phone: ${invoice.billingPhone}`] : []),
    ...(invoice.billingAddress ? wrap(`Billing address: ${invoice.billingAddress}`) : []),
    `Issued: ${dateLabel(invoice.issuedAt)}`,
    `Due: ${dateLabel(invoice.dueDate)}`,
    "",
    "Description | Qty | Unit price | Amount",
    ...(invoice.items || []).flatMap((item) =>
      wrap(`${item.description} | ${item.quantity} | ${invoice.currency} ${Number(item.unitPrice).toFixed(2)} | ${invoice.currency} ${Number(item.amount).toFixed(2)}`),
    ),
    "",
    `Subtotal: ${invoice.currency} ${Number(invoice.subtotal).toFixed(2)}`,
    `GST (${Number(invoice.gstPercent)}%): ${invoice.currency} ${Number(invoice.gstAmount).toFixed(2)}`,
    `Total: ${invoice.currency} ${Number(invoice.total).toFixed(2)}`,
    `Status: ${invoice.status}`,
  ];
  const pages = [];
  while (lines.length) pages.push(lines.splice(0, 52));

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const pageIds = [];
  for (const pageLines of pages) {
    const pageId = objects.length + 1;
    const contentId = pageId + 1;
    pageIds.push(`${pageId} 0 R`);
    const text = pageLines.map((line, index) =>
      `${index === 0 ? "" : "T* " }(${escapePdfText(line)}) Tj`,
    ).join("\n");
    const stream = `BT\n/F1 10 Tf\n50 780 Td\n12 TL\n${text}\nET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}\nendstream`,
    );
  }
  objects[1] = `<< /Type /Pages /Kids [${pageIds.join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "ascii");
};

module.exports = { buildInvoicePdf };
