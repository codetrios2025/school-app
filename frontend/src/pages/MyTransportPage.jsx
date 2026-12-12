import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DateCell,
  FormDialog,
  Input,
  PageHeader,
  PremiumDataTable,
  PrimaryButton,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
} from "../components/UI";
import API from "../services/api";
import { notify } from "../utils/toast.jsx";

const TABS = [
  { value: "route", label: "My route" },
  { value: "fees", label: "Transport fees" },
  { value: "trips", label: "Today's trip" },
];
const dataOf = (response) => response?.data?.data;
const errorText = (error) => error?.response?.data?.message || "Unable to load My Transport.";

export default function MyTransportPage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({ members: [], assignments: [], trips: [], fees: [] });
  const [memberId, setMemberId] = useState("");
  const [tab, setTab] = useState("route");
  const [dialog, setDialog] = useState(false);
  const [saving, setSaving] = useState(false);
  const [request, setRequest] = useState({ assignmentId: "", requestedStopId: "", reason: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await API.get("/transport/my");
      const result = dataOf(response) || {};
      setData({
        members: result.members || [],
        assignments: result.assignments || [],
        trips: result.trips || [],
        fees: result.fees || [],
      });
      setMemberId((current) => result.members?.some((member) => String(member.memberId) === current)
        ? current
        : String(result.members?.[0]?.memberId || ""));
    } catch (error) {
      notify.error(errorText(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);
  const selectedMember = data.members.find((member) => String(member.memberId) === memberId);
  const assignments = data.assignments.filter((item) => String(item.memberId) === memberId);
  const fees = data.fees.filter((fee) => String(fee.studentId) === memberId);
  const memberTrips = data.trips.filter((trip) => assignments.some((assignment) => String(assignment.routeId?._id) === String(trip.routeId)));
  const feeColumns = useMemo(() => [
    { field: "title", header: "Fee" },
    { field: "transportInvoicePeriod", header: "Period" },
    { field: "dueDate", header: "Due date", body: (fee) => <DateCell value={fee.dueDate} /> },
    { field: "amount", header: "Amount", body: (fee) => `₹${Number(fee.amount || 0).toFixed(2)}` },
    {
      field: "status",
      header: "Status",
      body: (fee) => {
        const paid = (fee.payments || []).reduce((total, payment) => total + Number(payment.amount || 0), 0);
        const outstanding = Math.max(0, Number(fee.amount || 0) - paid);
        return <StatusBadge>{outstanding ? (paid ? "partially paid" : "pending") : "paid"}</StatusBadge>;
      },
    },
  ], []);
  const submitRequest = async () => {
    setSaving(true);
    try {
      await API.post("/transport/my/change-requests", request);
      notify.success("Your stop-change request was sent to the Transport Manager.");
      setDialog(false);
      setRequest({ assignmentId: "", requestedStopId: "", reason: "" });
      await load();
    } catch (error) {
      notify.error(errorText(error));
    } finally {
      setSaving(false);
    }
  };
  const stopOptions = assignments.find((assignment) => assignment._id === request.assignmentId)?.routeId?.stops || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Transport"
        description="View your route, stops, daily trips, and transport fee status."
        breadcrumbs={["Portal", "My Transport"]}
      />
      {data.members.length > 1 && (
        <div className="max-w-sm">
          <Select label="Child" value={memberId} onChange={(event) => setMemberId(event.target.value)}>
            {data.members.map((member) => <option key={member.memberId} value={member.memberId}>{member.name}</option>)}
          </Select>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Active routes" value={assignments.length} />
        <StatCard label="Today's trips" value={memberTrips.length} />
        <StatCard
          label="Fees due"
          value={`₹${fees.reduce((sum, fee) => {
            const paid = (fee.payments || []).reduce((total, payment) => total + Number(payment.amount || 0), 0);
            return sum + Math.max(0, Number(fee.amount || 0) - paid);
          }, 0).toFixed(2)}`}
        />
      </div>
      <Tabs tabs={TABS} value={tab} onChange={setTab} />

      {tab === "route" && (
        <div className="space-y-4">
          {assignments.length === 0 && (
            <div className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-6 text-sm text-muted">
              No active transport assignment was found for {selectedMember?.name || "this account"}.
            </div>
          )}
          {assignments.map((assignment) => {
            const route = assignment.routeId || {};
            const vehicle = route.vehicleId || {};
            const driver = route.driverProfileId || {};
            const conductor = route.conductorProfileId || {};
            const routeStops = [...(route.stops || [])].sort((a, b) => a.sequence - b.sequence);
            return (
              <section key={assignment._id} className="space-y-4 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold text-[var(--color-text)]">{route.name || "Transport route"}</h2>
                    <p className="mt-1 text-sm text-muted">{vehicle.registrationNumber || "Vehicle pending"} · {assignment.shift} · {assignment.memberType}</p>
                  </div>
                  <StatusBadge>{assignment.status}</StatusBadge>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <p>Driver: {driver.staffId?.name || "Not assigned"}{driver.phone ? ` · ${driver.phone}` : ""}</p>
                  <p>Conductor: {conductor.staffId?.name || "Not assigned"}{conductor.phone ? ` · ${conductor.phone}` : ""}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-sm font-semibold">Pick-up and drop stops</p>
                    <ol className="mt-2 space-y-2">
                      {routeStops.map((item) => (
                        <li key={`${assignment._id}-${item.sequence}`} className="flex flex-wrap justify-between gap-2 rounded-lg border border-[var(--color-border)] px-4 py-3 text-sm">
                          <span>{item.sequence}. {item.stopId?.name || "Stop"}{item.stopId?.area ? ` · ${item.stopId.area}` : ""}</span>
                          <span className="text-muted">{item.pickupTime ? `Pick-up ${item.pickupTime}` : ""}{item.dropTime ? ` · Drop ${item.dropTime}` : ""}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div className="rounded-lg bg-[var(--color-app-bg)] p-4 text-sm">
                    <p>Assigned stop: <strong>{assignment.stopId?.name || "—"}</strong></p>
                    <p className="mt-2">Start date: <DateCell value={assignment.startDate} /></p>
                    <p className="mt-2">Transport fee plan: {assignment.feePlanId?.name || "Not applicable"}</p>
                  </div>
                </div>
                <PrimaryButton onClick={() => {
                  setRequest({ assignmentId: assignment._id, requestedStopId: "", reason: "" });
                  setDialog(true);
                }}>
                  Request change of stop
                </PrimaryButton>
              </section>
            );
          })}
        </div>
      )}

      {tab === "fees" && (
        <PremiumDataTable
          title="Transport fees"
          subtitle="Payments, receipts, and reminders are handled in the Fees module."
          columns={feeColumns}
          data={fees}
          loading={loading}
          hideExport
          emptyTitle="No transport invoices"
          emptyMessage="Transport fee invoices will appear here when generated."
        />
      )}

      {tab === "trips" && (
        <PremiumDataTable
          title="Today's trip status"
          columns={[
            { field: "routeId.name", header: "Route" },
            { field: "shift", header: "Shift", body: (trip) => trip.shift.replace(/_/g, " ") },
            { field: "status", header: "Status", body: (trip) => <StatusBadge>{trip.status}</StatusBadge> },
            { field: "startedAt", header: "Started", body: (trip) => trip.startedAt ? new Date(trip.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—" },
            { field: "delayReason", header: "Delay" },
          ]}
          data={memberTrips}
          loading={loading}
          hideExport
          emptyTitle="No trip logged today"
          emptyMessage="A trip status appears after the driver starts today's route."
        />
      )}

      <FormDialog visible={dialog} onHide={() => setDialog(false)} title="Request a stop change" subtitle="The Transport Manager will review your request." onSubmit={submitRequest} saving={saving} submitLabel="Send request">
        <Select label="Requested stop" required value={request.requestedStopId} onChange={(event) => setRequest({ ...request, requestedStopId: event.target.value })}>
          <option value="">Select a stop on your route</option>
          {stopOptions.map((item) => <option key={item.stopId?._id || item.stopId} value={item.stopId?._id || item.stopId}>{item.stopId?.name || "Stop"}{item.stopId?.area ? ` · ${item.stopId.area}` : ""}</option>)}
        </Select>
        <Input label="Reason" required minLength={5} value={request.reason} onChange={(event) => setRequest({ ...request, reason: event.target.value })} />
      </FormDialog>
    </div>
  );
}
