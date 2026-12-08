import { useCallback, useEffect, useState } from "react";
import API from "../services/api";
import PremiumDataTable from "./UI/PremiumDataTable";
import StatusBadge from "./UI/StatusBadge";
import { usePermission } from "../features/auth/permissions";

export default function RecordAuditHistory({ entityType, entityId }) {
  const canView = usePermission("audit_log", "view");
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!canView || !entityId) return;
    setLoading(true);
    setError("");
    try {
      const response = await API.get(`/data-management/audit/record/${entityType}/${entityId}`);
      setEntries(response.data.data || []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to load record history.");
    } finally {
      setLoading(false);
    }
  }, [canView, entityId, entityType]);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (!canView) return <p className="text-sm text-muted">Audit history is not enabled for your role.</p>;
  if (!entityId) return <p className="text-sm text-muted">Select a record to view its history.</p>;

  return (
    <PremiumDataTable
      title="Record history"
      subtitle="Append-only changes recorded for this item."
      columns={[
        { field: "createdAt", header: "When", body: (row) => row.createdAt ? new Date(row.createdAt).toLocaleString() : "—" },
        { field: "actorName", header: "User" },
        { field: "actorRole", header: "Role" },
        { field: "action", header: "Action", body: (row) => <StatusBadge>{row.action}</StatusBadge> },
        { field: "summary", header: "Summary" },
        { field: "before", header: "Changed from", body: (row) => <code className="text-xs">{JSON.stringify(row.before || {})}</code> },
        { field: "after", header: "Changed to", body: (row) => <code className="text-xs">{JSON.stringify(row.after || {})}</code> },
      ]}
      data={entries}
      loading={loading}
      error={error}
      onRetry={load}
      hideExport
      emptyTitle="No history yet"
      emptyMessage="Changes to this record will be shown here."
    />
  );
}
