import DetailDrawer from "./UI/DetailDrawer";
import Input from "./UI/Input";
import StatusBadge from "./UI/StatusBadge";

const days = (value) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const displayDate = (value) => value ? new Date(value).toLocaleDateString() : "—";

export default function LeaveBalanceDrawer({
  visible,
  onHide,
  employee,
  balances = [],
  requests = [],
  year,
  onYearChange,
  historyLoading = false,
  actions,
}) {
  const adjustments = balances.flatMap((balance) => (
    (balance.adjustments || []).map((adjustment) => ({
      ...adjustment,
      leaveTypeName: balance.name || balance.leaveTypeName,
      legacy: false,
    }))
  )).sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
  const legacyAdjustments = balances
    .filter((balance) => balance.legacyAdjustmentReason || (balance.adjustmentReason && !balance.adjustments?.length))
    .map((balance) => ({
      _id: `legacy-${balance._id}`,
      leaveTypeName: balance.name || balance.leaveTypeName,
      reason: balance.legacyAdjustmentReason || balance.adjustmentReason,
      createdAt: balance.legacyAdjustmentDate || balance.updatedAt,
      legacy: true,
    }));

  return (
    <DetailDrawer
      visible={visible}
      onHide={onHide}
      title={employee?.name || "Leave balances"}
      ariaLabel="leave balance details"
      actions={actions}
    >
      {employee && (
        <div className="space-y-5 p-4 sm:p-5">
          <div className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4">
            <p className="font-medium text-[var(--color-text)]">{employee.designation || employee.employeeRole || employee.employeeType}</p>
            <p className="mt-1 text-sm text-muted">
              Employee ID: {employee.employeeCode || employee.employeeId || "—"}
              {" · "}{employee.employeeType === "teacher" ? "Teacher" : "Staff"}
            </p>
          </div>

          <section className="space-y-3">
            <h3 className="font-semibold text-[var(--color-text)]">Leave balances</h3>
            <div className="overflow-x-auto rounded-card border border-[var(--color-border)]">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="bg-[var(--color-surface)] text-xs text-muted">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Leave type</th>
                    <th className="px-3 py-2.5 font-medium">Opening</th>
                    <th className="px-3 py-2.5 font-medium">Accrued</th>
                    <th className="px-3 py-2.5 font-medium">Used</th>
                    <th className="px-3 py-2.5 font-medium">Adjusted</th>
                    <th className="px-3 py-2.5 font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {balances.map((balance) => (
                    <tr key={balance.leaveTypeId || balance._id}>
                      <td className="px-3 py-2.5 font-medium">{balance.name || balance.leaveTypeName}</td>
                      <td className="px-3 py-2.5 tabular-nums">{days(balance.opening)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{days(balance.accrued)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{days(balance.used)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{days(balance.adjusted)}</td>
                      <td className="px-3 py-2.5 font-semibold tabular-nums">{days(balance.balance)}</td>
                    </tr>
                  ))}
                  {!balances.length && <tr><td className="px-3 py-4 text-muted" colSpan="6">No leave balances are available.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section data-testid="leave-history-panel" className="flex max-h-[280px] min-h-40 flex-col overflow-hidden rounded-card border border-[var(--color-border)]">
            <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2.5">
              <h3 className="font-semibold text-[var(--color-text)]">Leave history</h3>
              <Input
                label="Year"
                aria-label="Leave history year"
                type="number"
                min="2000"
                max="2200"
                value={year}
                onChange={(event) => onYearChange?.(Number(event.target.value))}
                className="w-28"
              />
            </div>
            <div data-testid="leave-history-scroll" className="min-h-0 flex-1 overflow-y-auto">
              {historyLoading ? <p className="p-3 text-sm text-muted">Loading leave history…</p> : requests.length ? (
                <ul data-testid="leave-history-list" className="divide-y divide-[var(--color-border)]">
                  {requests.map((request) => (
                    <li key={request._id} className="space-y-1 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium text-[var(--color-text)]">
                          {request.leaveTypeId?.name || request.leaveTypeName || "Leave"} · {days(request.days)} day(s)
                        </p>
                        <StatusBadge>{request.status}</StatusBadge>
                      </div>
                      <p className="text-sm text-muted">{request.fromDate} to {request.toDate}</p>
                      <p className="text-xs text-muted">Approver: {request.approverId?.name || (request.status === "pending" ? "Pending" : "—")}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="p-3 text-sm text-muted">No leave history for {year}.</p>}
            </div>
          </section>

          <section data-testid="leave-adjustments-panel" className="flex max-h-[280px] min-h-40 flex-col overflow-hidden rounded-card border border-[var(--color-border)]">
            <div className="sticky top-0 z-10 shrink-0 border-b border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2.5">
              <h3 className="font-semibold text-[var(--color-text)]">Adjustments</h3>
            </div>
            <div data-testid="leave-adjustments-scroll" className="min-h-0 flex-1 overflow-y-auto p-3">
              {adjustments.length || legacyAdjustments.length ? (
                <ul data-testid="leave-adjustments-list" className="space-y-2">
                  {[...adjustments, ...legacyAdjustments].map((adjustment) => (
                    <li key={adjustment._id || `${adjustment.leaveTypeName}-${adjustment.createdAt}`} className="rounded-card border border-[var(--color-border)] p-3">
                      <div className="flex flex-wrap justify-between gap-2 text-sm">
                        <span className="font-medium">{adjustment.leaveTypeName}</span>
                        <span className="tabular-nums">{adjustment.legacy ? "Earlier record" : `${adjustment.amount > 0 ? "+" : ""}${days(adjustment.amount)} days`}</span>
                      </div>
                      <p className="mt-1 text-sm text-muted">{adjustment.reason}</p>
                      <p className="mt-1 text-xs text-muted">{displayDate(adjustment.createdAt)}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="p-3 text-sm text-muted">No balance adjustments.</p>}
            </div>
          </section>
        </div>
      )}
    </DetailDrawer>
  );
}
