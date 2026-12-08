import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import API from "../services/api";
import { PageHeader, PremiumCard, StatusBadge } from "../components/UI";

export default function IDCardScanPage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [record, setRecord] = useState(null);
  const [failure, setFailure] = useState({ token: "", message: "" });
  const error = !token ? "Scan an ID card QR code to view its summary." :
    failure.token === token ? failure.message : "";

  useEffect(() => {
    let active = true;
    if (!token) return undefined;
    API.get(`/id-cards/verify/${encodeURIComponent(token)}`)
      .then((response) => {
        if (active) setRecord(response.data.data || null);
      })
      .catch((requestError) => {
        if (active) setFailure({
          token,
          message: requestError.response?.data?.message || "ID card not found in this branch.",
        });
      });
    return () => { active = false; };
  }, [token]);

  return (
    <div className="space-y-5">
      <PageHeader title="ID card scan" description="Branch-scoped member summary." breadcrumbs={["People", "ID Cards", "Scan"]} />
      <PremiumCard>
        {error ? <p role="status" className="text-sm text-muted">{error}</p> : record ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold text-[var(--color-text)]">{record.name}</h2><StatusBadge>{record.status}</StatusBadge></div>
            <p className="text-sm text-muted">{record.memberType === "student" ? "Student" : "Staff"} · {record.cardNumber}</p>
            {record.className && <p className="text-sm text-muted">Class: {record.className}{record.section ? ` · ${record.section}` : ""}</p>}
            {record.admissionNo && <p className="text-sm text-muted">Admission No.: {record.admissionNo}</p>}
            {record.designation && <p className="text-sm text-muted">Designation: {record.designation}</p>}
            <p className="text-sm text-muted">Valid until: {record.validUntil ? new Date(record.validUntil).toLocaleDateString() : "—"}</p>
          </div>
        ) : <p className="text-sm text-muted" role="status">Checking card…</p>}
      </PremiumCard>
    </div>
  );
}
