import { jsPDF } from "jspdf";
import API from "../services/api";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_LABELS = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
};

const getLogo = async (logoUrl) => {
  if (!logoUrl) return null;
  const response = await API.get(logoUrl, { responseType: "blob" });
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Unable to read the school logo"));
    reader.readAsDataURL(response.data);
  });
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to process the school logo");
  context.drawImage(image, 0, 0);
  return canvas.toDataURL("image/png");
};

export async function downloadTimetablePdf({ title, subtitle, template, entries, branding, fileName }) {
  const logo = await getLogo(branding?.logoUrl);
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const left = 10;
  const top = 14;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const periodWidth = 28;
  const dayWidth = (pageWidth - left * 2 - periodWidth) / DAYS.length;

  if (logo) pdf.addImage(logo, "PNG", left, top - 4, 16, 16, undefined, "FAST");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.text(branding?.schoolName || "School", logo ? left + 21 : left, top + 2);
  pdf.setFontSize(12);
  pdf.text(title, left, top + 18);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.text(subtitle || "", left, top + 24);

  const periods = [...(template?.periods || [])].sort((a, b) => a.order - b.order);
  const workingDays = DAYS.filter((day) => template?.workingDays?.includes(day));
  const headerY = top + 31;
  const rowHeight = 18;
  const tableWidth = periodWidth + dayWidth * workingDays.length;
  pdf.setFillColor(242, 239, 230);
  pdf.rect(left, headerY, tableWidth, 10, "F");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(8);
  pdf.text("Period", left + 2, headerY + 6.5);
  workingDays.forEach((day, index) => {
    pdf.text(DAY_LABELS[day], left + periodWidth + dayWidth * index + 2, headerY + 6.5);
  });

  periods.forEach((period, rowIndex) => {
    const y = headerY + 10 + rowHeight * rowIndex;
    const isBreak = period.type !== "class";
    if (isBreak) {
      pdf.setFillColor(248, 246, 239);
      pdf.rect(left, y, tableWidth, rowHeight, "F");
    }
    pdf.setDrawColor(220, 216, 205);
    pdf.rect(left, y, periodWidth, rowHeight);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7.5);
    pdf.text(
      `${period.name || `Period ${period.order}`}\n${period.startTime}–${period.endTime}`,
      left + 2,
      y + 6,
    );
    workingDays.forEach((day, columnIndex) => {
      const x = left + periodWidth + dayWidth * columnIndex;
      pdf.rect(x, y, dayWidth, rowHeight);
      if (isBreak) {
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(8);
        pdf.text(period.name || period.type, x + 2, y + 10);
        return;
      }
      const entry = entries.find((item) => item.day === day && item.periodOrder === period.order);
      if (!entry) return;
      const firstLine = entry.subjectId?.name || "Subject";
      const secondLine = entry.teacherId?.name || entry.classId?.className || "";
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8);
      pdf.text(pdf.splitTextToSize(firstLine, dayWidth - 4).slice(0, 2), x + 2, y + 7);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7);
      pdf.text(pdf.splitTextToSize(secondLine, dayWidth - 4).slice(0, 1), x + 2, y + 14);
    });
  });

  pdf.save(`${fileName}.pdf`);
}
