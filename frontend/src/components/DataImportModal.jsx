import { useState } from "react";
import { FaDownload } from "react-icons/fa";
import * as XLSX from "xlsx";
import API from "../services/api";
import FormDialog from "./UI/FormDialog";
import SecondaryButton from "./UI/SecondaryButton";
import { notify } from "../utils/toast.jsx";

const dateColumns = new Set(["dateOfBirth", "joiningDate"]);

const formatImportValue = (column, value) => {
  if (value instanceof Date && dateColumns.has(column)) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "number" && dateColumns.has(column)) {
    const dateParts = XLSX.SSF.parse_date_code(value);
    if (!dateParts) return String(value);
    return `${dateParts.y}-${String(dateParts.m).padStart(2, "0")}-${String(dateParts.d).padStart(2, "0")}`;
  }
  return typeof value === "number" ? String(value) : value;
};

const setNestedValue = (target, path, value) => {
  const keys = path.split(".");
  let current = target;
  keys.slice(0, -1).forEach((key) => {
    if (!current[key]) current[key] = {};
    current = current[key];
  });
  current[keys[keys.length - 1]] = value;
};

export default function DataImportModal({
  title,
  endpoint,
  columns,
  requiredColumns,
  sampleRow,
  onComplete,
  onClose,
}) {
  const [file, setFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);

  const downloadTemplate = () => {
    const worksheet = XLSX.utils.aoa_to_sheet([columns, sampleRow]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Import");
    XLSX.writeFile(workbook, `${title.toLowerCase()}-import-template.xlsx`);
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

    setImporting(true);
    setResult(null);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), {
        type: "array",
        cellDates: true,
      });
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!worksheet) throw new Error("The selected file has no worksheet");

      const [headerRow, ...dataRows] = XLSX.utils.sheet_to_json(worksheet, {
        header: 1,
        defval: "",
        raw: true,
      });
      const headers = (headerRow || []).map((value) => String(value).trim());
      const missingHeaders = requiredColumns.filter(
        (column) => !headers.includes(column),
      );
      if (missingHeaders.length) {
        throw new Error(`Missing required columns: ${missingHeaders.join(", ")}`);
      }

      const rows = dataRows
        .map((row, index) => ({ row, rowNumber: index + 2 }))
        .filter(({ row }) => row.some((value) => value !== "" && value !== null))
        .map(({ row, rowNumber }) => {
          const record = {};
          headers.forEach((header, index) => {
            if (!columns.includes(header)) return;
            const value = formatImportValue(header, row[index]);
            if (value === "" || value === null || value === undefined) return;
            setNestedValue(record, header, value);
          });
          record.__rowNumber = rowNumber;
          return record;
        });
      if (!rows.length) throw new Error("The selected file contains no data rows");
      if (rows.length > 500) throw new Error("Import files are limited to 500 records");
      if (new Blob([JSON.stringify({ rows })]).size > 900 * 1024) {
        throw new Error("This import is too large; split it into smaller files");
      }

      const response = await notify.promise(
        API.post(endpoint, { rows }),
        {
          loading: "Importing records...",
          success: (result) => result.data.data.failed
            ? {
                type: "error",
                message: `Imported ${result.data.data.created + result.data.data.updated} records; ${result.data.data.failed} rows need attention`,
              }
            : `Import complete: ${result.data.data.created} created, ${result.data.data.updated} updated`,
          error: (requestError) => requestError.response?.data?.message ||
            requestError.message || "Unable to import file",
        },
      );
      setResult(response.data.data);
      await onComplete?.();
      return true;
    } catch (error) {
      notify.error(
        error.response?.data?.message || error.message || "Unable to import file",
      );
      return false;
    } finally {
      setImporting(false);
    }
  };

  return (
    <FormDialog
      visible
      onHide={onClose}
      title={`Import ${title}`}
      subtitle="Match existing records by ID first, then by email. Blank optional cells are left unchanged."
      size="lg"
      onSubmit={importFile}
      saving={importing}
      submitDisabled={!file}
      submitLabel={importing ? "Importing..." : "Import records"}
      cancelLabel="Close"
    >
      <section className="rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-app-bg)] p-4 md:col-span-2">
        <h3 className="font-semibold text-[var(--color-text)]">Before you import</h3>
        <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-[var(--color-muted)]">
          <li>Use the template headings exactly. Required columns are listed below.</li>
          <li>For student imports, use an existing class name and section.</li>
          <li>New accounts are created with credentials sent by email.</li>
          <li>Existing accounts are updated without resetting their password.</li>
        </ul>
        <details className="mt-2 text-sm text-[var(--color-muted)]">
          <summary className="cursor-pointer font-medium">Show required columns</summary>
          <p className="mt-1 break-words">{requiredColumns.join(", ")}</p>
        </details>
        <SecondaryButton type="button" className="mt-3" icon={<FaDownload aria-hidden="true" />} onClick={downloadTemplate}>
          Download template
        </SecondaryButton>
      </section>

      <label className="premium-field premium-file-dropzone md:col-span-2">
        <span className="premium-field-label">Excel or CSV file</span>
        <input
          type="file"
          accept=".xlsx,.xls,.csv"
          required
          onChange={(event) => {
            setFile(event.target.files?.[0] || null);
            setResult(null);
          }}
          className="premium-form-control mt-2 w-full p-2 file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--color-accent-soft)] file:px-3 file:py-2 file:font-semibold file:text-[var(--color-text)]"
        />
      </label>

      {result && (
        <div className="space-y-3 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-app-bg)] p-4 text-sm md:col-span-2">
          <p className="font-semibold text-[var(--color-text)]">
            {result.created} created · {result.updated} updated · {result.failed} failed
          </p>
          {result.errors?.length > 0 && (
            <ul className="max-h-36 space-y-1 overflow-y-auto text-[var(--color-danger)]">
              {result.errors.map((item) => (
                <li key={`${item.row}-${item.message}`}>Row {item.row}: {item.message}</li>
              ))}
            </ul>
          )}
          {result.emailWarnings > 0 && (
            <p className="text-[var(--color-warning)]">{result.emailWarnings} account email(s) could not be sent.</p>
          )}
        </div>
      )}
    </FormDialog>
  );
}
