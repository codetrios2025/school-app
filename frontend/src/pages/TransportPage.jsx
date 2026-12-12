import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  DateCell,
  DetailDrawer,
  FormDialog,
  Input,
  NameInput,
  PageHeader,
  PhoneInput,
  PremiumDataTable,
  PrimaryButton,
  SecondaryButton,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
} from "../components/UI";
import API from "../services/api";
import { notify } from "../utils/toast.jsx";

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "vehicles", label: "Vehicles" },
  { value: "routes", label: "Routes & stops" },
  { value: "assignments", label: "Assignments" },
  { value: "trips", label: "Trips" },
  { value: "fees", label: "Transport fees" },
  { value: "requests", label: "Change requests" },
  { value: "reports", label: "Reports" },
  { value: "settings", label: "Settings" },
];
const dataOf = (response) => response?.data?.data;
const errorText = (error, fallback) => error?.response?.data?.message || fallback;
const dateInput = (value = new Date()) => new Date(value).toISOString().slice(0, 10);
const emptyVehicle = {
  registrationNumber: "", type: "bus", make: "", model: "", seatingCapacity: "40",
  fuelType: "diesel", gpsDeviceId: "",
};
const emptyStop = { name: "", area: "", zone: "", distanceKm: "" };
const emptyRoute = {
  name: "", code: "", vehicleId: "", driverProfileId: "", conductorProfileId: "",
  shift: "both", startTime: "", stops: [],
};
const emptyAssignment = {
  memberType: "student", classId: "", sectionId: "", memberId: "", routeId: "",
  stopId: "", shift: "both", startDate: dateInput(), endDate: "", overrideReason: "",
};
const emptyFeePlan = {
  name: "", basis: "stop", stopId: "", zone: "", minimumDistanceKm: "",
  maximumDistanceKm: "", amount: "", frequency: "monthly", effectiveFrom: dateInput(),
};

export default function TransportPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = TABS.some((tab) => tab.value === searchParams.get("tab"))
    ? searchParams.get("tab")
    : "overview";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState({});
  const [vehicles, setVehicles] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [stops, setStops] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [trips, setTrips] = useState([]);
  const [feePlans, setFeePlans] = useState([]);
  const [requests, setRequests] = useState([]);
  const [operations, setOperations] = useState({ maintenance: [], fuel: [], incidents: [], expiring: [], feesSummary: {} });
  const [settings, setSettings] = useState({});
  const [dialog, setDialog] = useState("");
  const [saving, setSaving] = useState(false);
  const [vehicleForm, setVehicleForm] = useState(emptyVehicle);
  const [stopForm, setStopForm] = useState(emptyStop);
  const [routeForm, setRouteForm] = useState(emptyRoute);
  const [assignmentForm, setAssignmentForm] = useState(emptyAssignment);
  const [feePlanForm, setFeePlanForm] = useState(emptyFeePlan);
  const [profileForm, setProfileForm] = useState({
    staffId: "", duty: "driver", licenceNumber: "", licenceExpiry: "",
    badgeNumber: "", phone: "", emergencyContactName: "", emergencyContact: "",
  });
  const [classes, setClasses] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [candidateQuery, setCandidateQuery] = useState("");
  const [staffCandidates, setStaffCandidates] = useState([]);
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [requestReview, setRequestReview] = useState({ request: null, decision: "approve", reason: "" });
  const [operationForm, setOperationForm] = useState({
    vehicleId: "", date: dateInput(), type: "", description: "", cost: "",
    nextDueDate: "", litres: "", amount: "", odometer: "", action: "",
  });
  const [documentForm, setDocumentForm] = useState({ vehicleId: "", type: "insurance", expiresAt: "", file: null });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [
        summaryResponse, vehiclesResponse, profilesResponse, stopsResponse, routesResponse,
        assignmentsResponse, tripsResponse, feePlansResponse, requestsResponse, operationsResponse, settingsResponse,
      ] = await Promise.all([
        API.get("/transport/summary"),
        API.get("/transport/vehicles"),
        API.get("/transport/staff-profiles"),
        API.get("/transport/stops"),
        API.get("/transport/routes"),
        API.get("/transport/assignments"),
        API.get("/transport/trips"),
        API.get("/transport/fee-plans"),
        API.get("/transport/change-requests"),
        API.get("/transport/operations"),
        API.get("/transport/settings"),
      ]);
      setSummary(dataOf(summaryResponse) || {});
      setVehicles(dataOf(vehiclesResponse) || []);
      setProfiles(dataOf(profilesResponse) || []);
      setStops(dataOf(stopsResponse) || []);
      setRoutes(dataOf(routesResponse) || []);
      setAssignments(dataOf(assignmentsResponse) || []);
      setTrips(dataOf(tripsResponse) || []);
      setFeePlans(dataOf(feePlansResponse) || []);
      setRequests(dataOf(requestsResponse) || []);
      setOperations(dataOf(operationsResponse) || {});
      setSettings(dataOf(settingsResponse) || {});
    } catch (requestError) {
      const message = errorText(requestError, "Unable to load Transport.");
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  const changeTab = (tab) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", tab);
    setSearchParams(next);
  };
  const submit = async (operation, successMessage) => {
    setSaving(true);
    try {
      await operation();
      notify.success(successMessage);
      setDialog("");
      await load();
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to save Transport details."));
    } finally {
      setSaving(false);
    }
  };
  const loadClasses = async () => {
    try {
      setClasses(dataOf(await API.get("/transport/members")) || []);
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to load classes."));
    }
  };
  const loadCandidates = async (memberType, classId) => {
    if (memberType === "student" && !classId) {
      setCandidates([]);
      return;
    }
    try {
      const response = await API.get("/transport/members", {
        params: {
          memberType,
          ...(classId ? { classId } : {}),
        },
      });
      setCandidates(dataOf(response) || []);
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to load members."));
    }
  };
  const loadStaffCandidates = async () => {
    try {
      const response = await API.get("/transport/members", { params: { memberType: "staff" } });
      setStaffCandidates(dataOf(response) || []);
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to load staff."));
    }
  };
  const openAssignment = async () => {
    setAssignmentForm({ ...emptyAssignment, startDate: dateInput() });
    setDialog("assignment");
    await loadClasses();
  };
  const openProfile = async (duty) => {
    setProfileForm({ staffId: "", duty, licenceNumber: "", licenceExpiry: "", badgeNumber: "", phone: "", emergencyContactName: "", emergencyContact: "" });
    setDialog("profile");
    await loadStaffCandidates();
  };
  const saveAssignment = () => submit(
    () => API.post("/transport/assignments", {
      ...assignmentForm,
      endDate: assignmentForm.endDate || null,
    }),
    "Transport assigned and fee invoices created.",
  );
  const saveRoute = () => submit(() => API.post("/transport/routes", {
    ...routeForm,
    stops: routeForm.stops.map((stopId, index) => ({ stopId, sequence: index + 1 })),
  }), "Route saved.");
  const saveFeePlan = () => submit(() => API.post("/transport/fee-plans", {
    ...feePlanForm,
    amount: Number(feePlanForm.amount),
    stopId: feePlanForm.basis === "stop" ? feePlanForm.stopId : null,
    minimumDistanceKm: feePlanForm.basis === "distance" ? Number(feePlanForm.minimumDistanceKm) : null,
    maximumDistanceKm: feePlanForm.basis === "distance" ? Number(feePlanForm.maximumDistanceKm) : null,
  }), "Transport fee plan saved.");
  const stopTransport = async (assignment) => {
    const endDate = window.prompt("Enter the last transport date (YYYY-MM-DD)", dateInput());
    if (!endDate) return;
    await submit(
      () => API.post(`/transport/assignments/${assignment._id}/stop`, { endDate }),
      "Transport stopped and future unpaid invoices adjusted.",
    );
  };
  const reviewRequest = () => submit(
    () => API.put(`/transport/change-requests/${requestReview.request._id}`, {
      decision: requestReview.decision,
      reason: requestReview.reason,
    }),
    `Request ${requestReview.decision === "approve" ? "approved" : "rejected"}.`,
  );
  const saveSettings = () => submit(() => API.put("/transport/settings", settings), "Transport settings saved.");
  const saveVehicle = () => {
    const operation = vehicleForm._id
      ? API.put(`/transport/vehicles/${vehicleForm._id}`, vehicleForm)
      : API.post("/transport/vehicles", { ...vehicleForm, seatingCapacity: Number(vehicleForm.seatingCapacity) });
    return submit(() => operation, vehicleForm._id ? "Vehicle updated." : "Vehicle added.");
  };
  const uploadDocument = () => {
    if (!documentForm.file) {
      notify.error("Choose a private vehicle document to upload.");
      return;
    }
    const body = new FormData();
    body.append("document", documentForm.file);
    if (documentForm.expiresAt) body.append("expiresAt", documentForm.expiresAt);
    return submit(
      () => API.post(`/transport/vehicles/${documentForm.vehicleId}/documents/${documentForm.type}`, body),
      "Vehicle document uploaded.",
    );
  };
  const openOperation = (kind) => {
    setOperationForm({ vehicleId: "", date: dateInput(), type: "", description: "", cost: "", nextDueDate: "", litres: "", amount: "", odometer: "", action: "" });
    setDialog(kind);
  };
  const saveOperation = (kind) => {
    const body = { ...operationForm };
    body.nextDueDate = body.nextDueDate || null;
    for (const field of ["cost", "litres", "amount", "odometer"]) {
      if (body[field] !== "") body[field] = Number(body[field]);
    }
    return submit(() => API.post(`/transport/operations/${kind}`, body), `${kind === "incidents" ? "Incident" : kind[0].toUpperCase() + kind.slice(1)} saved.`);
  };
  const downloadReport = async () => {
    try {
      const response = await API.get("/transport/reports/assignments.csv", { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "transport-assignments.csv";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      notify.error(errorText(requestError, "Unable to export Transport report."));
    }
  };

  const vehicleColumns = useMemo(() => [
    { field: "registrationNumber", header: "Vehicle" },
    { field: "type", header: "Type", body: (vehicle) => vehicle.type.toUpperCase() },
    { field: "seatingCapacity", header: "Seats" },
    { field: "fuelType", header: "Fuel" },
    { field: "status", header: "Status", body: (vehicle) => <StatusBadge>{vehicle.status}</StatusBadge> },
    {
      field: "documents",
      header: "Documents",
      body: (vehicle) => {
        const expired = (vehicle.documents || []).filter((document) => document.expiresAt && new Date(document.expiresAt) < new Date()).length;
        const expiring = (vehicle.documents || []).filter((document) => document.expiresAt && new Date(document.expiresAt) <= new Date(Date.now() + 30 * 86400000)).length;
        return expired ? `${expired} expired` : expiring ? `${expiring} expiring` : "Current";
      },
    },
  ], []);
  const routeColumns = useMemo(() => [
    { field: "name", header: "Route", body: (route) => <button className="font-semibold text-primary-700" onClick={() => setSelectedRoute(route)}>{route.name}</button> },
    { field: "code", header: "Code" },
    { field: "vehicleId.registrationNumber", header: "Vehicle" },
    { field: "shift", header: "Shift", body: (route) => route.shift.replace(/_/g, " ") },
    { field: "stops", header: "Stops", body: (route) => route.stops?.length || 0 },
    { field: "status", header: "Status", body: (route) => <StatusBadge>{route.status}</StatusBadge> },
  ], []);
  const assignmentColumns = useMemo(() => [
    { field: "memberName", header: "Member" },
    { field: "memberType", header: "Type", body: (row) => row.memberType[0].toUpperCase() + row.memberType.slice(1) },
    { field: "routeId.name", header: "Route" },
    { field: "stopId.name", header: "Stop" },
    { field: "shift", header: "Shift", body: (row) => row.shift },
    { field: "startDate", header: "From", body: (row) => <DateCell value={row.startDate} /> },
    { field: "status", header: "Status", body: (row) => <StatusBadge>{row.status}</StatusBadge> },
  ], []);
  const tripColumns = useMemo(() => [
    { field: "routeId.name", header: "Route" },
    { field: "vehicleId.registrationNumber", header: "Vehicle" },
    { field: "tripDate", header: "Date", body: (trip) => <DateCell value={trip.tripDate} /> },
    { field: "shift", header: "Shift", body: (trip) => trip.shift.replace(/_/g, " ") },
    { field: "status", header: "Status", body: (trip) => <StatusBadge>{trip.status}</StatusBadge> },
    { field: "delayReason", header: "Delay reason" },
  ], []);
  const requestColumns = useMemo(() => [
    { field: "assignmentId.memberName", header: "Member" },
    { field: "assignmentId.routeId.name", header: "Current route" },
    { field: "requestedStopId.name", header: "Requested stop" },
    { field: "reason", header: "Reason" },
    { field: "status", header: "Status", body: (request) => <StatusBadge>{request.status}</StatusBadge> },
  ], []);

  const assignmentRoute = routes.find((route) => String(route._id) === assignmentForm.routeId);
  const classRows = classes.filter((item) => item.className === assignmentForm.className);
  const sections = [...new Set(classRows.map((item) => item.section).filter(Boolean))];
  const eligibleClasses = [...new Set(classes.map((item) => item.className))];
  const stopsForRoute = assignmentRoute?.stops || [];
  const visibleCandidates = candidates.filter((member) => {
    const query = candidateQuery.trim().toLocaleLowerCase();
    return !query || [member.name, member.admissionNo, member.employeeId, member.designation]
      .some((value) => String(value || "").toLocaleLowerCase().includes(query));
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transport"
        description="Manage branch vehicles, routes, assignments, trips, and transport fees."
        breadcrumbs={["Operations", "Transport"]}
        actions={<SecondaryButton onClick={load}>Refresh</SecondaryButton>}
      />
      <Tabs
        tabs={TABS}
        value={activeTab}
        onChange={changeTab}
        className="!rounded-b-none !border-b-0"
      />

      {activeTab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Active vehicles" value={summary.activeVehicles || 0} />
            <StatCard label="Routes" value={summary.routes || 0} />
            <StatCard label="Members using transport" value={summary.membersUsingTransport || 0} />
            <StatCard label="Seats available" value={summary.seatsAvailable || 0} />
            <StatCard label="Documents expiring" value={summary.documentsExpiringSoon || 0} />
          </div>
          <PremiumDataTable
            title="Expiring and expired documents"
            columns={[
              { field: "registrationNumber", header: "Vehicle" },
              { field: "type", header: "Document", body: (row) => row.type.replace(/_/g, " ") },
              { field: "expiresAt", header: "Expires", body: (row) => <DateCell value={row.expiresAt} /> },
              { field: "expired", header: "Status", body: (row) => <StatusBadge>{row.expired ? "Expired" : "Expiring soon"}</StatusBadge> },
            ]}
            data={operations.expiring || []}
            loading={loading}
            hideExport
            emptyTitle="Documents are current"
            emptyMessage="No vehicle documents are due to expire in the next 30 days."
          />
        </div>
      )}

      {activeTab === "vehicles" && (
        <PremiumDataTable
          title="Vehicles"
          columns={vehicleColumns}
          data={vehicles}
          loading={loading}
          error={error}
          onRetry={load}
          hideExport
          onAdd={() => { setVehicleForm(emptyVehicle); setDialog("vehicle"); }}
          addLabel="Add vehicle"
          permissionModule="transport"
          rowActions={{
            moreActions: (vehicle) => [
              {
                label: "Edit",
                onSelect: () => {
                  setVehicleForm({
                    _id: vehicle._id,
                    registrationNumber: vehicle.registrationNumber,
                    type: vehicle.type,
                    make: vehicle.make || "",
                    model: vehicle.model || "",
                    seatingCapacity: String(vehicle.seatingCapacity),
                    fuelType: vehicle.fuelType,
                    status: vehicle.status,
                    gpsDeviceId: vehicle.gpsDeviceId || "",
                  });
                  setDialog("vehicle");
                },
              },
              {
                label: "Upload document",
                onSelect: () => {
                  setDocumentForm({ vehicleId: vehicle._id, type: "insurance", expiresAt: "", file: null });
                  setDialog("document");
                },
              },
            ],
          }}
          emptyTitle="No vehicles"
          emptyMessage="Add a vehicle to start creating routes."
        />
      )}

      {activeTab === "routes" && (
        <div className="space-y-6">
          <PremiumDataTable
            title="Routes"
            columns={routeColumns}
            data={routes}
            loading={loading}
            hideExport
            onAdd={() => { setRouteForm(emptyRoute); setDialog("route"); }}
            addLabel="Add route"
            permissionModule="transport"
            emptyTitle="No routes"
            emptyMessage="Create routes and arrange their stops."
          />
          <PremiumDataTable
            title="Shared stops"
            columns={[
              { field: "name", header: "Stop" },
              { field: "area", header: "Area / landmark" },
              { field: "zone", header: "Zone" },
              { field: "distanceKm", header: "Distance (km)" },
            ]}
            data={stops}
            loading={loading}
            hideExport
            onAdd={() => { setStopForm(emptyStop); setDialog("stop"); }}
            addLabel="Add stop"
            permissionModule="transport"
            emptyTitle="No stops"
            emptyMessage="Shared stops can be reused by multiple routes."
          />
          <div className="flex flex-wrap gap-3">
            <SecondaryButton onClick={() => openProfile("driver")}>Add driver profile</SecondaryButton>
            <SecondaryButton onClick={() => openProfile("conductor")}>Add conductor profile</SecondaryButton>
          </div>
        </div>
      )}

      {activeTab === "assignments" && (
        <PremiumDataTable
          title="Transport assignments"
          columns={assignmentColumns}
          data={assignments}
          loading={loading}
          error={error}
          onRetry={load}
          hideExport
          onAdd={openAssignment}
          addLabel="Assign member"
          permissionModule="transport"
          globalFilterFields={["memberName", "memberType", "shift"]}
          rowActions={{
            moreActions: (row) => row.status === "active"
              ? [{ label: "Stop transport", onSelect: () => stopTransport(row) }]
              : [],
          }}
          emptyTitle="No assignments"
          emptyMessage="Assign active students, teachers, or staff to a route and stop."
        />
      )}

      {activeTab === "trips" && (
        <PremiumDataTable
          title="Daily trip log"
          columns={tripColumns}
          data={trips}
          loading={loading}
          hideExport
          onAdd={() => setDialog("trip")}
          addLabel="Start trip"
          permissionModule="transport"
          emptyTitle="No trips"
          emptyMessage="Trips are logged by route, date, and shift."
          rowActions={{
            moreActions: (trip) => trip.status === "started"
              ? [{ label: "Trip completed", onSelect: () => submit(() => API.put(`/transport/trips/${trip._id}`, { action: "complete" }), "Trip completed.") }]
              : [],
          }}
        />
      )}

      {activeTab === "fees" && (
        <PremiumDataTable
          title="Transport fee plans"
          subtitle="Student invoices are created in Fees and respect existing concessions and payment workflows."
          columns={[
            { field: "name", header: "Plan" },
            { field: "basis", header: "Basis" },
            { field: "stopId.name", header: "Stop / zone" },
            { field: "amount", header: "Amount", body: (plan) => `₹${Number(plan.amount || 0).toFixed(2)}` },
            { field: "frequency", header: "Frequency" },
            { field: "effectiveFrom", header: "Effective from", body: (plan) => <DateCell value={plan.effectiveFrom} /> },
          ]}
          data={feePlans}
          loading={loading}
          hideExport
          onAdd={() => { setFeePlanForm({ ...emptyFeePlan, effectiveFrom: dateInput() }); setDialog("fee-plan"); }}
          addLabel="Add fee plan"
          permissionModule="transport"
          emptyTitle="No fee plans"
          emptyMessage="Configure an effective fare by stop, zone, or distance."
        />
      )}

      {activeTab === "requests" && (
        <PremiumDataTable
          title="Parent stop-change requests"
          columns={requestColumns}
          data={requests}
          loading={loading}
          hideExport
          rowActions={{
            moreActions: (request) => request.status === "pending"
              ? [
                { label: "Approve", onSelect: () => { setRequestReview({ request, decision: "approve", reason: "" }); setDialog("review"); } },
                { label: "Reject", onSelect: () => { setRequestReview({ request, decision: "reject", reason: "" }); setDialog("review"); } },
              ]
              : [],
          }}
          emptyTitle="No change requests"
          emptyMessage="Parent requests to change a stop will appear here."
        />
      )}

      {activeTab === "reports" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-6">
            <div>
              <h2 className="font-semibold text-[var(--color-text)]">Route and fee reports</h2>
              <p className="mt-1 text-sm text-muted">Export active members by route and stop. Collected and pending fees remain in Fees.</p>
            </div>
            <PrimaryButton onClick={downloadReport}>Export assignments CSV</PrimaryButton>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <StatCard label="Transport fees collected" value={`₹${Number(operations.feesSummary?.collected || 0).toFixed(2)}`} />
            <StatCard label="Transport fees invoiced" value={`₹${Number(operations.feesSummary?.invoiced || 0).toFixed(2)}`} />
          </div>
          <PremiumDataTable
            title="Vehicle maintenance"
            columns={[
              { field: "vehicleId.registrationNumber", header: "Vehicle" },
              { field: "type", header: "Type" },
              { field: "date", header: "Date", body: (item) => <DateCell value={item.date} /> },
              { field: "cost", header: "Cost", body: (item) => `₹${Number(item.cost || 0).toFixed(2)}` },
            ]}
            data={operations.maintenance || []}
            loading={loading}
            hideExport
            onAdd={() => openOperation("maintenance")}
            addLabel="Add maintenance"
            permissionModule="transport"
          />
          <div className="flex flex-wrap gap-3">
            <SecondaryButton onClick={() => openOperation("fuel")}>Add fuel entry</SecondaryButton>
            <SecondaryButton onClick={() => openOperation("incidents")}>Add incident</SecondaryButton>
          </div>
          <PremiumDataTable
            title="Fuel entries"
            columns={[
              { field: "vehicleId.registrationNumber", header: "Vehicle" },
              { field: "date", header: "Date", body: (item) => <DateCell value={item.date} /> },
              { field: "litres", header: "Litres" },
              { field: "amount", header: "Amount", body: (item) => `₹${Number(item.amount || 0).toFixed(2)}` },
              { field: "odometer", header: "Odometer" },
            ]}
            data={operations.fuel || []}
            loading={loading}
            hideExport
            emptyTitle="No fuel entries"
            emptyMessage="Fuel entries and mileage data will appear here."
          />
          <PremiumDataTable
            title="Incidents"
            columns={[
              { field: "vehicleId.registrationNumber", header: "Vehicle" },
              { field: "date", header: "Date", body: (item) => <DateCell value={item.date} /> },
              { field: "description", header: "Incident" },
              { field: "action", header: "Action taken" },
            ]}
            data={operations.incidents || []}
            loading={loading}
            hideExport
            emptyTitle="No incidents"
            emptyMessage="Vehicle incident records will appear here."
          />
        </div>
      )}

      {activeTab === "settings" && (
        <div className="max-w-3xl space-y-4 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-6">
          <h2 className="text-lg font-semibold">Transport settings</h2>
          {[
            ["prorateFees", "Prorate the first and last transport fee period by service dates"],
            ["carryPromotedStudents", "Carry active transport assignments to the next academic year"],
            ["tripAttendanceEnabled", "Enable conductor trip attendance"],
            ["notifyParentsOnTrip", "Allow trip-start and trip-complete parent alerts"],
          ].map(([field, label]) => (
            <label key={field} className="flex items-start gap-3 text-sm text-[var(--color-text)]">
              <input type="checkbox" checked={Boolean(settings[field])} onChange={(event) => setSettings({ ...settings, [field]: event.target.checked })} />
              {label}
            </label>
          ))}
          <PrimaryButton loading={saving} onClick={saveSettings}>Save settings</PrimaryButton>
        </div>
      )}

      <FormDialog visible={dialog === "vehicle"} onHide={() => setDialog("")} title={vehicleForm._id ? "Edit vehicle" : "Add vehicle"} onSubmit={saveVehicle} saving={saving} submitLabel={vehicleForm._id ? "Update vehicle" : "Save vehicle"}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Registration number" required value={vehicleForm.registrationNumber} onChange={(event) => setVehicleForm({ ...vehicleForm, registrationNumber: event.target.value })} />
          <Select label="Vehicle type" value={vehicleForm.type} onChange={(event) => setVehicleForm({ ...vehicleForm, type: event.target.value })}>
            <option value="bus">Bus</option><option value="van">Van</option><option value="auto">Auto</option>
          </Select>
          <Input label="Make" value={vehicleForm.make} onChange={(event) => setVehicleForm({ ...vehicleForm, make: event.target.value })} />
          <Input label="Model" value={vehicleForm.model} onChange={(event) => setVehicleForm({ ...vehicleForm, model: event.target.value })} />
          <Input label="Seating capacity" type="number" min="1" value={vehicleForm.seatingCapacity} onChange={(event) => setVehicleForm({ ...vehicleForm, seatingCapacity: event.target.value })} />
          <Select label="Fuel type" value={vehicleForm.fuelType} onChange={(event) => setVehicleForm({ ...vehicleForm, fuelType: event.target.value })}>
            {["diesel", "petrol", "cng", "electric", "other"].map((item) => <option key={item} value={item}>{item}</option>)}
          </Select>
          {vehicleForm._id && <Select label="Status" value={vehicleForm.status || "active"} onChange={(event) => setVehicleForm({ ...vehicleForm, status: event.target.value })}><option value="active">Active</option><option value="in_repair">In repair</option><option value="retired">Retired</option></Select>}
          <Input label="GPS device ID (optional)" value={vehicleForm.gpsDeviceId} onChange={(event) => setVehicleForm({ ...vehicleForm, gpsDeviceId: event.target.value })} />
        </div>
      </FormDialog>
      <FormDialog visible={dialog === "document"} onHide={() => setDialog("")} title="Upload vehicle document" onSubmit={uploadDocument} saving={saving} submitLabel="Upload privately">
        <div className="grid gap-4">
          <Select label="Document type" value={documentForm.type} onChange={(event) => setDocumentForm({ ...documentForm, type: event.target.value })}>
            {["insurance", "fitness", "pollution", "permit", "road_tax"].map((type) => <option key={type} value={type}>{type.replace(/_/g, " ")}</option>)}
          </Select>
          <Input label="Expiry date" type="date" value={documentForm.expiresAt} onChange={(event) => setDocumentForm({ ...documentForm, expiresAt: event.target.value })} />
          <Input label="Document file" type="file" accept=".pdf,.jpg,.jpeg,.png" required onChange={(event) => setDocumentForm({ ...documentForm, file: event.target.files?.[0] || null })} />
          <p className="text-sm text-muted">Files are stored privately and can only be downloaded by authorized Transport users.</p>
        </div>
      </FormDialog>

      <FormDialog visible={dialog === "stop"} onHide={() => setDialog("")} title="Add shared stop" onSubmit={() => submit(() => API.post("/transport/stops", { ...stopForm, distanceKm: stopForm.distanceKm ? Number(stopForm.distanceKm) : null }), "Stop added.")} saving={saving} submitLabel="Save stop">
        <div className="grid gap-4 sm:grid-cols-2">
          <NameInput label="Stop name" required value={stopForm.name} onChange={(event) => setStopForm({ ...stopForm, name: event.target.value })} />
          <Input label="Area / landmark" value={stopForm.area} onChange={(event) => setStopForm({ ...stopForm, area: event.target.value })} />
          <Input label="Zone" value={stopForm.zone} onChange={(event) => setStopForm({ ...stopForm, zone: event.target.value })} />
          <Input label="Distance (km)" type="number" min="0" value={stopForm.distanceKm} onChange={(event) => setStopForm({ ...stopForm, distanceKm: event.target.value })} />
        </div>
      </FormDialog>

      <FormDialog visible={dialog === "profile"} onHide={() => setDialog("")} title={profileForm.duty === "driver" ? "Driver profile" : "Conductor / attendant profile"} subtitle="This links transport duties to an existing Staff record." onSubmit={() => submit(() => API.post("/transport/staff-profiles", profileForm), "Transport staff profile saved.")} saving={saving} submitLabel="Save profile">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Staff member" required value={profileForm.staffId} onChange={(event) => setProfileForm({ ...profileForm, staffId: event.target.value })}>
            <option value="">Select active staff</option>
            {staffCandidates.map((staff) => <option key={staff.memberId} value={staff.memberId}>{staff.name} · {staff.employeeId}</option>)}
          </Select>
          <Input label="Driving licence number" value={profileForm.licenceNumber} onChange={(event) => setProfileForm({ ...profileForm, licenceNumber: event.target.value })} />
          <Input label="Licence expiry" type="date" value={profileForm.licenceExpiry} onChange={(event) => setProfileForm({ ...profileForm, licenceExpiry: event.target.value })} />
          <Input label="Badge number" value={profileForm.badgeNumber} onChange={(event) => setProfileForm({ ...profileForm, badgeNumber: event.target.value })} />
          <PhoneInput label="Phone" value={profileForm.phone} onChange={(event) => setProfileForm({ ...profileForm, phone: event.target.value })} />
          <NameInput label="Emergency contact name" value={profileForm.emergencyContactName} onChange={(event) => setProfileForm({ ...profileForm, emergencyContactName: event.target.value })} />
          <PhoneInput label="Emergency contact phone" value={profileForm.emergencyContact} onChange={(event) => setProfileForm({ ...profileForm, emergencyContact: event.target.value })} />
        </div>
      </FormDialog>

      <FormDialog visible={dialog === "route"} onHide={() => setDialog("")} title="Create route" onSubmit={saveRoute} saving={saving} submitLabel="Save route">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Route name" required value={routeForm.name} onChange={(event) => setRouteForm({ ...routeForm, name: event.target.value })} />
          <Input label="Route code" required value={routeForm.code} onChange={(event) => setRouteForm({ ...routeForm, code: event.target.value })} />
          <Select label="Vehicle" required value={routeForm.vehicleId} onChange={(event) => setRouteForm({ ...routeForm, vehicleId: event.target.value })}>
            <option value="">Select vehicle</option>{vehicles.filter((vehicle) => vehicle.status === "active").map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.registrationNumber} · {vehicle.seatingCapacity} seats</option>)}
          </Select>
          <Select label="Shift" value={routeForm.shift} onChange={(event) => setRouteForm({ ...routeForm, shift: event.target.value })}>
            <option value="morning_pickup">Morning pick-up</option><option value="afternoon_drop">Afternoon drop</option><option value="both">Both</option>
          </Select>
          <Select label="Driver" value={routeForm.driverProfileId} onChange={(event) => setRouteForm({ ...routeForm, driverProfileId: event.target.value })}>
            <option value="">No driver</option>{profiles.filter((profile) => profile.duty === "driver").map((profile) => <option key={profile._id} value={profile._id}>{profile.staffId?.name}</option>)}
          </Select>
          <Select label="Conductor / attendant" value={routeForm.conductorProfileId} onChange={(event) => setRouteForm({ ...routeForm, conductorProfileId: event.target.value })}>
            <option value="">None</option>{profiles.filter((profile) => profile.duty === "conductor").map((profile) => <option key={profile._id} value={profile._id}>{profile.staffId?.name}</option>)}
          </Select>
          <Input label="Start time" type="time" value={routeForm.startTime} onChange={(event) => setRouteForm({ ...routeForm, startTime: event.target.value })} />
          <Select label="Stops (select sequence)" multiple value={routeForm.stops} onChange={(event) => setRouteForm({ ...routeForm, stops: [...event.target.selectedOptions].map((option) => option.value) })}>
            {stops.filter((stop) => stop.isActive).map((stop) => <option key={stop._id} value={stop._id}>{stop.name} · {stop.area}</option>)}
          </Select>
        </div>
      </FormDialog>

      <FormDialog visible={dialog === "assignment"} onHide={() => setDialog("")} title="Assign transport" subtitle="Member must be active and enrolled in the current academic year." onSubmit={saveAssignment} saving={saving} submitLabel="Assign and create fees">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Member type" value={assignmentForm.memberType} onChange={async (event) => {
            const memberType = event.target.value;
            setAssignmentForm({ ...emptyAssignment, memberType, startDate: dateInput() });
            setCandidateQuery("");
            setCandidates([]);
            if (memberType !== "student") await loadCandidates(memberType);
          }}>
            <option value="student">Student</option><option value="teacher">Teacher</option><option value="staff">Staff</option>
          </Select>
          {assignmentForm.memberType === "student" && (
            <>
              <Select label="Class" value={assignmentForm.className || ""} onChange={(event) => {
                const className = event.target.value;
                setAssignmentForm({ ...assignmentForm, className, sectionId: "", memberId: "" });
              }}>
                <option value="">Select class</option>{eligibleClasses.map((className) => <option key={className} value={className}>{className}</option>)}
              </Select>
              <Select label="Section" disabled={!assignmentForm.className} value={assignmentForm.sectionId} onChange={async (event) => {
                const selectedClass = classRows.find((item) => item.section === event.target.value);
                setAssignmentForm({ ...assignmentForm, sectionId: event.target.value, classId: selectedClass?._id || "", memberId: "" });
                if (selectedClass) await loadCandidates("student", selectedClass._id);
              }}>
                <option value="">Select section</option>{sections.map((section) => <option key={section} value={section}>{section}</option>)}
              </Select>
            </>
          )}
          <Input
            label={assignmentForm.memberType === "student" ? "Search by name or admission number" : "Search by name"}
            disabled={assignmentForm.memberType === "student" && !assignmentForm.classId}
            value={candidateQuery}
            onChange={(event) => setCandidateQuery(event.target.value)}
          />
          <Select label={assignmentForm.memberType === "student" ? "Student" : assignmentForm.memberType === "teacher" ? "Teacher" : "Staff member"} required disabled={assignmentForm.memberType === "student" && !assignmentForm.classId} value={assignmentForm.memberId} onChange={(event) => setAssignmentForm({ ...assignmentForm, memberId: event.target.value })}>
            <option value="">Select member</option>{visibleCandidates.map((member) => <option key={member.memberId} value={member.memberId}>{member.name}{member.admissionNo ? ` · ${member.admissionNo}` : member.designation ? ` · ${member.designation}` : ""}</option>)}
          </Select>
          <Select label="Route" required value={assignmentForm.routeId} onChange={(event) => setAssignmentForm({ ...assignmentForm, routeId: event.target.value, stopId: "" })}>
            <option value="">Select route</option>{routes.filter((route) => route.status === "active").map((route) => <option key={route._id} value={route._id}>{route.name} · {route.vehicleId?.registrationNumber}</option>)}
          </Select>
          <Select label="Stop" required disabled={!assignmentForm.routeId} value={assignmentForm.stopId} onChange={(event) => setAssignmentForm({ ...assignmentForm, stopId: event.target.value })}>
            <option value="">Select route stop</option>{stopsForRoute.map((item) => <option key={item.stopId?._id || item.stopId} value={item.stopId?._id || item.stopId}>{item.stopId?.name || "Stop"} · {item.pickupTime || item.dropTime}</option>)}
          </Select>
          <Select label="Member shift" value={assignmentForm.shift} onChange={(event) => setAssignmentForm({ ...assignmentForm, shift: event.target.value })}>
            <option value="pickup">Pick-up only</option><option value="dropoff">Drop only</option><option value="both">Both</option>
          </Select>
          <Input label="Start date" type="date" required value={assignmentForm.startDate} onChange={(event) => setAssignmentForm({ ...assignmentForm, startDate: event.target.value })} />
          <Input label="End date (optional)" type="date" min={assignmentForm.startDate} value={assignmentForm.endDate} onChange={(event) => setAssignmentForm({ ...assignmentForm, endDate: event.target.value })} />
          <Input label="Branch Admin override reason (if needed)" value={assignmentForm.overrideReason} onChange={(event) => setAssignmentForm({ ...assignmentForm, overrideReason: event.target.value })} />
        </div>
      </FormDialog>

      <FormDialog visible={dialog === "fee-plan"} onHide={() => setDialog("")} title="Transport fee plan" onSubmit={saveFeePlan} saving={saving} submitLabel="Save fee plan">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Plan name" required value={feePlanForm.name} onChange={(event) => setFeePlanForm({ ...feePlanForm, name: event.target.value })} />
          <Select label="Fare basis" value={feePlanForm.basis} onChange={(event) => setFeePlanForm({ ...feePlanForm, basis: event.target.value })}>
            <option value="stop">By stop</option><option value="zone">By zone</option><option value="distance">By distance</option>
          </Select>
          {feePlanForm.basis === "stop" && <Select label="Stop" required value={feePlanForm.stopId} onChange={(event) => setFeePlanForm({ ...feePlanForm, stopId: event.target.value })}><option value="">Select stop</option>{stops.map((stop) => <option key={stop._id} value={stop._id}>{stop.name}</option>)}</Select>}
          {feePlanForm.basis === "zone" && <Input label="Zone" required value={feePlanForm.zone} onChange={(event) => setFeePlanForm({ ...feePlanForm, zone: event.target.value })} />}
          {feePlanForm.basis === "distance" && <><Input label="Minimum distance (km)" type="number" value={feePlanForm.minimumDistanceKm} onChange={(event) => setFeePlanForm({ ...feePlanForm, minimumDistanceKm: event.target.value })} /><Input label="Maximum distance (km)" type="number" value={feePlanForm.maximumDistanceKm} onChange={(event) => setFeePlanForm({ ...feePlanForm, maximumDistanceKm: event.target.value })} /></>}
          <Input label="Amount (₹)" type="number" min="0" step="0.01" value={feePlanForm.amount} onChange={(event) => setFeePlanForm({ ...feePlanForm, amount: event.target.value })} />
          <Select label="Frequency" value={feePlanForm.frequency} onChange={(event) => setFeePlanForm({ ...feePlanForm, frequency: event.target.value })}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></Select>
          <Input label="Effective from" type="date" required value={feePlanForm.effectiveFrom} onChange={(event) => setFeePlanForm({ ...feePlanForm, effectiveFrom: event.target.value })} />
        </div>
      </FormDialog>

      <FormDialog visible={dialog === "trip"} onHide={() => setDialog("")} title="Start trip" onSubmit={() => submit(() => API.post("/transport/trips", {
        routeId: routeForm.tripRouteId,
        tripDate: dateInput(),
        shift: routeForm.tripShift || "morning_pickup",
      }), "Trip started.")} saving={saving} submitLabel="Trip started">
        <Select label="Route" value={routeForm.tripRouteId || ""} onChange={(event) => setRouteForm({ ...routeForm, tripRouteId: event.target.value })}>
          <option value="">Select route</option>{routes.map((route) => <option key={route._id} value={route._id}>{route.name}</option>)}
        </Select>
        <Select label="Shift" value={routeForm.tripShift || "morning_pickup"} onChange={(event) => setRouteForm({ ...routeForm, tripShift: event.target.value })}>
          <option value="morning_pickup">Morning pick-up</option><option value="afternoon_drop">Afternoon drop</option>
        </Select>
      </FormDialog>

      <FormDialog visible={dialog === "review"} onHide={() => setDialog("")} title={`Review stop change · ${requestReview.decision}`} onSubmit={reviewRequest} saving={saving} submitLabel={requestReview.decision === "approve" ? "Approve request" : "Reject request"}>
        <Input label="Decision reason (required)" required value={requestReview.reason} onChange={(event) => setRequestReview({ ...requestReview, reason: event.target.value })} />
      </FormDialog>

      <FormDialog visible={dialog === "maintenance"} onHide={() => setDialog("")} title="Add vehicle maintenance" onSubmit={() => saveOperation("maintenance")} saving={saving} submitLabel="Save maintenance">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Vehicle" required value={operationForm.vehicleId} onChange={(event) => setOperationForm({ ...operationForm, vehicleId: event.target.value })}>
            <option value="">Select vehicle</option>{vehicles.map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.registrationNumber}</option>)}
          </Select>
          <Input label="Date" type="date" required value={operationForm.date} onChange={(event) => setOperationForm({ ...operationForm, date: event.target.value })} />
          <Input label="Maintenance type" required value={operationForm.type} onChange={(event) => setOperationForm({ ...operationForm, type: event.target.value })} />
          <Input label="Cost" type="number" min="0" step="0.01" value={operationForm.cost} onChange={(event) => setOperationForm({ ...operationForm, cost: event.target.value })} />
          <Input label="Next due date" type="date" value={operationForm.nextDueDate} onChange={(event) => setOperationForm({ ...operationForm, nextDueDate: event.target.value })} />
          <Input label="Description" value={operationForm.description} onChange={(event) => setOperationForm({ ...operationForm, description: event.target.value })} />
        </div>
      </FormDialog>
      <FormDialog visible={dialog === "fuel"} onHide={() => setDialog("")} title="Add fuel entry" onSubmit={() => saveOperation("fuel")} saving={saving} submitLabel="Save fuel entry">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Vehicle" required value={operationForm.vehicleId} onChange={(event) => setOperationForm({ ...operationForm, vehicleId: event.target.value })}>
            <option value="">Select vehicle</option>{vehicles.map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.registrationNumber}</option>)}
          </Select>
          <Input label="Date" type="date" required value={operationForm.date} onChange={(event) => setOperationForm({ ...operationForm, date: event.target.value })} />
          <Input label="Litres" type="number" min="0" step="0.01" required value={operationForm.litres} onChange={(event) => setOperationForm({ ...operationForm, litres: event.target.value })} />
          <Input label="Amount" type="number" min="0" step="0.01" required value={operationForm.amount} onChange={(event) => setOperationForm({ ...operationForm, amount: event.target.value })} />
          <Input label="Odometer" type="number" min="0" required value={operationForm.odometer} onChange={(event) => setOperationForm({ ...operationForm, odometer: event.target.value })} />
        </div>
      </FormDialog>
      <FormDialog visible={dialog === "incidents"} onHide={() => setDialog("")} title="Add vehicle incident" onSubmit={() => saveOperation("incidents")} saving={saving} submitLabel="Save incident">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Vehicle" required value={operationForm.vehicleId} onChange={(event) => setOperationForm({ ...operationForm, vehicleId: event.target.value })}>
            <option value="">Select vehicle</option>{vehicles.map((vehicle) => <option key={vehicle._id} value={vehicle._id}>{vehicle.registrationNumber}</option>)}
          </Select>
          <Input label="Date" type="date" required value={operationForm.date} onChange={(event) => setOperationForm({ ...operationForm, date: event.target.value })} />
          <Input label="Description" required value={operationForm.description} onChange={(event) => setOperationForm({ ...operationForm, description: event.target.value })} />
          <Input label="Action taken" value={operationForm.action} onChange={(event) => setOperationForm({ ...operationForm, action: event.target.value })} />
        </div>
      </FormDialog>

      <DetailDrawer
        visible={Boolean(selectedRoute)}
        onHide={() => setSelectedRoute(null)}
        title={selectedRoute?.name || "Route details"}
        actions={<SecondaryButton onClick={() => setSelectedRoute(null)}>Close</SecondaryButton>}
      >
        {selectedRoute && (
          <div className="space-y-4">
            <p>Vehicle: {selectedRoute.vehicleId?.registrationNumber || "—"} · {selectedRoute.vehicleId?.seatingCapacity || 0} seats</p>
            <p>Driver: {selectedRoute.driverProfileId?.staffId?.name || "Not assigned"}</p>
            <p>Conductor: {selectedRoute.conductorProfileId?.staffId?.name || "Not assigned"}</p>
            <h3 className="font-semibold">Stops</h3>
            <ol className="space-y-3">{[...(selectedRoute.stops || [])].sort((a, b) => a.sequence - b.sequence).map((stop) => <li key={`${stop.sequence}-${stop.stopId?._id}`} className="rounded-lg border border-[var(--color-border)] p-4">{stop.sequence}. {stop.stopId?.name} · {stop.pickupTime || stop.dropTime}</li>)}</ol>
            <PrimaryButton onClick={async () => {
              try {
                const response = await API.get(`/transport/routes/${selectedRoute._id}/sheet.pdf`, { responseType: "blob" });
                const url = URL.createObjectURL(response.data);
                const anchor = document.createElement("a");
                anchor.href = url;
                anchor.download = `route-${selectedRoute.code}.pdf`;
                anchor.click();
                URL.revokeObjectURL(url);
              } catch (requestError) {
                notify.error(errorText(requestError, "Unable to download route sheet."));
              }
            }}>Download route sheet</PrimaryButton>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
