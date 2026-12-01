import { useState } from "react";
import { FaDownload } from "react-icons/fa";
import * as XLSX from "xlsx";
import API from "../services/api";
import FormDialog from "./UI/FormDialog";
import Select from "./UI/Select";
import SecondaryButton from "./UI/SecondaryButton";
import Card from "./UI/Card";
import { notify } from "../utils/toast.jsx";

const columns = [
  "admissionNo", "rollNumber", "studentEmail", "title", "academicYear",
  "amount", "dueDate", "currency", "description",
];
const sampleRow = [
  "ADM-001", "1", "student@example.com", "Tuition fee",
  "2026-2027", 5000, "2026-11-30", "INR", "Term 1 tuition",
];

const readDate = (value) => {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "number") {
    const date = XLSX.SSF.parse_date_code(value);
    if (date) return `${date.y}-${String(date.m).padStart(2, "0")}-${String(date.d).padStart(2, "0")}`;
  }
  return value;
};

export default function FeeImportModal({ classes = [], onComplete, onClose }) {
  const [scope, setScope] = useState("all");
  const [classId, setClassId] = useState("");
  const [file, setFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);

  const downloadTemplate = () => {
    const worksheet = XLSX.utils.aoa_to_sheet([columns, sampleRow]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Fees");
    XLSX.writeFile(workbook, "school-fees-import-template.xlsx");
  };

  const importFile = async (event) => {
    event.preventDefault();
    if (!file) {
      notify.error("Choose an Excel or CSV file first");
      return false;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify.error("Import files must be 5 MB or smaller");
      return false;
    }
    if (scope === "class" && !classId) {
      notify.error("Select a class for class-wise import");
      return false;
    }
    setImporting(true);
    setResult(null);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!worksheet) throw new Error("The selected file has no worksheet");
      const [headerRow, ...dataRows] = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "", raw: true });
      const headers = (headerRow || []).map((value) => String(value).trim());
      const missingHeaders = ["title", "academicYear", "amount", "dueDate"].filter((column) => !headers.includes(column));
      if (missingHeaders.length) throw new Error(`Missing required columns: ${missingHeaders.join(", ")}`);
      const rows = dataRows
        .map((row, index) => ({ row, rowNumber: index + 2 }))
        .filter(({ row }) => row.some((value) => value !== "" && value !== null))
        .map(({ row, rowNumber }) => {
          const record = {};
          headers.forEach((header, index) => {
            if (!columns.includes(header)) return;
            const value = header === "dueDate" ? readDate(row[index]) : row[index];
            if (value === "" || value === null || value === undefined) return;
            record[header] = String(value).trim();
          });
          record.__rowNumber = rowNumber;
          return record;
        });
      if (!rows.length) throw new Error("The selected file contains no data rows");
      if (rows.length > 500) throw new Error("Imports are limited to 500 spreadsheet rows");
      if (new Blob([JSON.stringify({ rows })]).size > 900 * 1024) throw new Error("This import is too large; split it into smaller files");
      const response = await notify.promise(
        API.post("/fees/import", { rows, ...(scope === "class" && { classId }) }),
        {
          loading: "Importing fees...",
          success: (result) => result.data.data.failed
            ? {
                type: "error",
                message: `Imported ${result.data.data.created} created and ${result.data.data.updated} updated fee records; ${result.data.data.failed} rows need attention`,
              }
            : `Import complete: ${result.data.data.created} created, ${result.data.data.updated} updated`,
          error: (requestError) => requestError.response?.data?.message ||
            requestError.message || "Unable to import fees",
        },
      );
      setResult(response.data.data);
      await onComplete?.();
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || error.message || "Unable to import fees");
      return false;
    } finally {
      setImporting(false);
    }
  };

  return (
    <FormDialog
      visible
      onHide={onClose}
      title="Import student fees"
      subtitle="Upload a spreadsheet to create or update fee records."
      size="lg"
      onSubmit={importFile}
      saving={importing}
      submitDisabled={!file || (scope === "class" && !classId)}
      submitLabel={importing ? "Importing..." : "Import fees"}
      cancelLabel="Close"
    >
      <Select label="Import scope" value={scope} onChange={(event) => setScope(event.target.value)}>
        <option value="all">All school students</option>
        <option value="class">Class-wise</option>
      </Select>
      {scope === "class" && (
        <Select label="Class and section" required value={classId} onChange={(event) => setClassId(event.target.value)}>
          <option value="">Select class</option>
          {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} - {schoolClass.section}</option>)}
        </Select>
      )}
      <Card className="border-[var(--color-border)] bg-[var(--color-app-bg)] p-4 md:col-span-2">
        <p className="font-semibold text-[var(--color-text)]">Spreadsheet format</p>
        <p className="mt-1 text-sm text-[var(--color-muted)]">Required: title, academicYear, amount, dueDate. Identify students with admissionNo, rollNumber, or studentEmail.</p>
        <SecondaryButton type="button" className="mt-3" icon={<FaDownload aria-hidden="true" />} onClick={downloadTemplate}>Download Excel template</SecondaryButton>
      </Card>
      <label className="premium-field premium-file-dropzone md:col-span-2">
        <span className="premium-field-label">Excel or CSV file (max 500 rows, 5 MB)</span>
        <input type="file" required accept=".xlsx,.xls,.csv" onChange={(event) => { setFile(event.target.files?.[0] || null); setResult(null); }} className="premium-form-control mt-2 w-full p-2 file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--color-accent-soft)] file:px-3 file:py-2 file:font-semibold file:text-[var(--color-text)]" />
      </label>
      {result && (
        <Card className="p-4 md:col-span-2">
          <p className="font-semibold text-[var(--color-text)]">{result.created} created · {result.updated} updated · {result.failed} failed</p>
          {result.errors?.length > 0 && <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto text-sm text-[var(--color-danger)]">{result.errors.map((item) => <li key={`${item.row}-${item.message}`}>Row {item.row}: {item.message}</li>)}</ul>}
        </Card>
      )}
    </FormDialog>
  );
}
