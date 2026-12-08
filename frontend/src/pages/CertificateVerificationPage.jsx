import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { FiCheckCircle, FiXCircle } from "react-icons/fi";
import API from "../services/api";
import { PageHeader, PremiumCard, StatusBadge } from "../components/UI";

export default function CertificateVerificationPage() {
  const { token } = useParams();
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    API.get(`/certificates/verify/${encodeURIComponent(token)}`)
      .then((response) => {
        if (active) setRecord(response.data.data || { valid: false });
      })
      .catch(() => {
        if (active) setRecord({ valid: false });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  const valid = record?.valid === true;
  const cancelled = record?.cancelled === true;
  const issuedDate = record?.issueDate ? new Date(record.issueDate).toLocaleDateString() : "—";

  return (
    <main className="min-h-screen bg-[var(--color-app-bg)] px-4 py-10 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-5">
        <PageHeader title="Certificate verification" description="Verify a certificate issued by the school." />
        <PremiumCard className="space-y-5">
          {loading ? (
            <p className="text-sm text-muted" role="status">Checking certificate…</p>
          ) : !valid ? (
            <div className="flex items-start gap-3">
              <FiXCircle className="mt-1 shrink-0 text-danger" aria-hidden="true" />
              <div>
                <h2 className="font-semibold text-[var(--color-text)]">{cancelled ? "Certificate cancelled" : "Certificate not found"}</h2>
                <p className="mt-1 text-sm text-muted">{cancelled ? "This certificate is no longer valid." : "We could not verify this certificate."}</p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <FiCheckCircle className="text-success" aria-hidden="true" />
                  <h2 className="font-semibold text-[var(--color-text)]">Certificate is valid</h2>
                </div>
                <StatusBadge>{record.typeLabel}</StatusBadge>
              </div>
              <dl className="grid gap-4 border-t border-[var(--color-border)] pt-4 sm:grid-cols-2">
                <div><dt className="text-sm text-muted">Certificate number</dt><dd className="mt-1 font-medium text-[var(--color-text)]">{record.certificateNo}</dd></div>
                <div><dt className="text-sm text-muted">Student</dt><dd className="mt-1 font-medium text-[var(--color-text)]">{record.studentName}</dd></div>
                <div><dt className="text-sm text-muted">Class</dt><dd className="mt-1 font-medium text-[var(--color-text)]">{record.className || "—"}</dd></div>
                <div><dt className="text-sm text-muted">Issued on</dt><dd className="mt-1 font-medium text-[var(--color-text)]">{issuedDate}</dd></div>
                <div className="sm:col-span-2"><dt className="text-sm text-muted">School</dt><dd className="mt-1 font-medium text-[var(--color-text)]">{record.schoolName}</dd></div>
              </dl>
            </>
          )}
        </PremiumCard>
      </div>
    </main>
  );
}
