import { Dialog } from "primereact/dialog";
import { jsPDF } from "jspdf";
import { FiDownload, FiPrinter, FiX } from "react-icons/fi";
import Badge from "./UI/Badge";
import IconButton from "./UI/IconButton";
import SecondaryButton from "./UI/SecondaryButton";

const csvValue = (value) => {
  let safeValue = String(value ?? "");
  if (/^[=+\-@]/.test(safeValue)) safeValue = `'${safeValue}`;
  return `"${safeValue.replace(/"/g, '""')}"`;
};

const downloadCredentialsCsv = (credentials) => {
  const rows = [
    ["Student", "Account type", "Login ID", "Temporary password"],
    ...credentials.map((credential) => [
      credential.student,
      credential.accountType,
      credential.loginId,
      credential.temporaryPassword,
    ]),
  ];
  const content = `\uFEFF${rows.map((row) => row.map(csvValue).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "portal-temporary-credentials.csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const downloadCredentialSlips = (credentials) => {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const pageHeight = pdf.internal.pageSize.getHeight();
  let y = 18;

  credentials.forEach((credential, index) => {
    const description = [
      `Student: ${credential.student || "Student"}`,
      `Account: ${credential.accountType || "Portal"}`,
      `Login ID: ${credential.loginId}`,
      `Temporary password: ${credential.temporaryPassword}`,
      "Change this password after the first login.",
    ];
    const lines = description.flatMap((line) => pdf.splitTextToSize(line, 170));
    const blockHeight = lines.length * 7 + 16;
    if (y + blockHeight > pageHeight - 15) {
      pdf.addPage();
      y = 18;
    }

    pdf.setDrawColor(190, 196, 205);
    pdf.roundedRect(18, y, 174, blockHeight, 3, 3);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.text("School Portal Credentials", 24, y + 10);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.text(lines, 24, y + 18);
    y += blockHeight + 8;
    if (index < credentials.length - 1 && y > pageHeight - 45) {
      pdf.addPage();
      y = 18;
    }
  });

  pdf.save("portal-credential-slips.pdf");
};

export default function PortalAccountsResultDialog({ visible, onHide, result }) {
  if (!result) return null;
  const credentials = result.credentials || [];
  const studentResults = result.results || [];

  return (
    <Dialog
      visible={visible}
      onHide={onHide}
      modal
      closable={false}
      draggable={false}
      resizable={false}
      className="premium-dialog premium-dialog--lg"
      breakpoints={{ "640px": "calc(100vw - 2rem)" }}
      header={(
        <div className="flex w-full items-start justify-between gap-4">
          <div className="premium-dialog-heading">
            <h2>Portal access results &amp; credentials</h2>
            <p>Review each student and save any temporary credentials before closing.</p>
          </div>
          <IconButton icon={<FiX aria-hidden="true" />} aria-label="Close dialog" size="sm" onClick={onHide} />
        </div>
      )}
    >
      <div className="max-h-[70vh] space-y-5 overflow-y-auto">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-3">
            <p className="text-xs text-muted">New accounts</p>
            <p className="mt-1 text-xl font-semibold text-[var(--color-text)]">{result.created || 0}</p>
          </div>
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-3">
            <p className="text-xs text-muted">Existing accounts</p>
            <p className="mt-1 text-xl font-semibold text-[var(--color-text)]">{result.alreadyExisted || 0}</p>
          </div>
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-3">
            <p className="text-xs text-muted">Skipped</p>
            <p className="mt-1 text-xl font-semibold text-[var(--color-text)]">{result.skipped?.length || 0}</p>
          </div>
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-3">
            <p className="text-xs text-muted">Failed</p>
            <p className="mt-1 text-xl font-semibold text-[var(--color-text)]">{result.failed?.length || 0}</p>
          </div>
        </div>

        <section>
          <h3 className="mb-2 text-sm font-semibold text-[var(--color-text)]">Student results</h3>
          {studentResults.length ? (
            <div className="overflow-x-auto rounded-xl border border-[var(--color-border)]">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="bg-[var(--color-app-bg)] text-xs uppercase text-muted">
                  <tr><th className="px-3 py-2">Student</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Reason</th></tr>
                </thead>
                <tbody>
                  {studentResults.map((item, index) => {
                    const emailWarning = (result.emailWarnings || []).find((warning) =>
                      warning.student === item.student &&
                      (!item.loginId || warning.loginId === item.loginId),
                    );
                    return (
                      <tr key={`${item.studentId || item.student}-${index}`} className="border-t border-[var(--color-border)]">
                        <td className="px-3 py-2 font-medium text-[var(--color-text)]">{item.student}</td>
                        <td className="px-3 py-2"><Badge variant={item.status === "Created" ? "success" : item.status === "Failed" ? "danger" : item.status === "Skipped" ? "warning" : "neutral"}>{item.status}</Badge></td>
                        <td className="px-3 py-2 text-muted">
                          {item.reason}
                          {emailWarning && <span className="mt-1 block text-warning">Email: {emailWarning.reason}</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {(result.skipped || []).filter((item) => !studentResults.some((row) => row.studentId === item.studentId)).map((item, index) => (
                    <tr key={`skipped-${item.studentId || index}`} className="border-t border-[var(--color-border)]">
                      <td className="px-3 py-2 font-medium text-[var(--color-text)]">{item.student}</td>
                      <td className="px-3 py-2"><Badge variant="warning">Skipped</Badge></td>
                      <td className="px-3 py-2 text-muted">{item.reason}</td>
                    </tr>
                  ))}
                  {(result.failed || []).filter((item) => !studentResults.some((row) => row.studentId === item.studentId)).map((item, index) => (
                    <tr key={`failed-${item.studentId || index}`} className="border-t border-[var(--color-border)]">
                      <td className="px-3 py-2 font-medium text-[var(--color-text)]">{item.student}</td>
                      <td className="px-3 py-2"><Badge variant="danger">Failed</Badge></td>
                      <td className="px-3 py-2 text-muted">{item.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-xl border border-[var(--color-border)] p-3 text-sm text-muted">No student account changes were made.</p>
          )}
        </section>

        <section className="rounded-xl border border-[var(--color-border)] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--color-text)]">Credentials</h3>
              <p className="mt-1 text-sm text-muted">
                {credentials.length
                  ? "Temporary passwords are shown only in this response. They will not be available again after this dialog closes."
                  : "No new temporary credentials were generated. Existing account passwords are never revealed."}
              </p>
            </div>
            {credentials.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <SecondaryButton onClick={() => downloadCredentialsCsv(credentials)} icon={<FiDownload aria-hidden="true" />}>Download credentials (CSV)</SecondaryButton>
                <SecondaryButton onClick={() => downloadCredentialSlips(credentials)} icon={<FiPrinter aria-hidden="true" />}>Print credential slips (PDF)</SecondaryButton>
              </div>
            )}
          </div>
          {credentials.length > 0 && (
            <>
              <p className="mt-3 rounded-lg bg-warning/10 p-3 text-sm text-warning">Share these credentials securely. Each account must change its temporary password at first login.</p>
              <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--color-border)]">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="bg-[var(--color-app-bg)] text-xs uppercase text-muted">
                    <tr><th className="px-3 py-2">Student</th><th className="px-3 py-2">Account</th><th className="px-3 py-2">Login ID</th><th className="px-3 py-2">Temporary password</th></tr>
                  </thead>
                  <tbody>
                    {credentials.map((credential, index) => (
                      <tr key={`${credential.loginId}-${index}`} className="border-t border-[var(--color-border)]">
                        <td className="px-3 py-2">{credential.student}</td>
                        <td className="px-3 py-2">{credential.accountType}</td>
                        <td className="px-3 py-2 font-mono">{credential.loginId}</td>
                        <td className="px-3 py-2 font-mono">{credential.temporaryPassword}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </Dialog>
  );
}
