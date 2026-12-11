import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FiAward, FiCheckCircle, FiDownload, FiFileText, FiPlus } from "react-icons/fi";
import API from "../services/api";
import {
  Button,
  DetailDrawer,
  FormDialog,
  Input,
  PageHeader,
  PremiumCard,
  PremiumDataTable,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
} from "../components/UI";
import { usePermission } from "../features/auth/permissions";
import { useSelector } from "react-redux";
import { notify } from "../utils/toast.jsx";

const TYPES = [
  ["transfer", "Transfer Certificate"],
  ["bonafide", "Bonafide Certificate"],
  ["character", "Character Certificate"],
  ["study", "Study Certificate"],
  ["fee", "Fee Certificate"],
  ["dob", "Date of Birth Certificate"],
  ["migration_no_dues", "Migration / No Dues Letter"],
];
const PORTAL_TYPES = TYPES.filter(([key]) =>
  ["transfer", "bonafide", "study", "fee", "character"].includes(key));
const tabs = [
  { value: "requests", label: "Requests" },
  { value: "register", label: "Issue Register" },
  { value: "reports", label: "Reports" },
  { value: "templates", label: "Templates" },
];
const blankForm = { studentId: "", type: "bonafide", reason: "" };
const blankTc = {
  dateOfLeaving: "",
  reason: "",
  conduct: "",
  lastClassStudied: "",
  promotionStatus: "",
  feePaidUpTo: "",
  remarks: "",
};

export default function CertificatesPage({ portal = false }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const canEdit = usePermission("certificates", "edit");
  const canCreate = usePermission("certificates", "create");
  const canExport = usePermission("certificates", "export");
  const isOrgAdmin = user?.roleName === "Org Admin";
  const isBranchAdmin = user?.roleName === "Branch Admin";
  const [tab, setTab] = useState("requests");
  const [requests, setRequests] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [branding, setBranding] = useState({});
  const [brandLogoUrl, setBrandLogoUrl] = useState("");
  const [students, setStudents] = useState([]);
  const [overview, setOverview] = useState({});
  const [reports, setReports] = useState(null);
  const [checksState, setChecksState] = useState({ requestId: "", data: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState("");
  const [form, setForm] = useState(blankForm);
  const [tcDetails, setTcDetails] = useState(blankTc);
  const [bulk, setBulk] = useState({ classId: "", type: "bonafide" });
  const [overrideReason, setOverrideReason] = useState("");
  const [templateDraft, setTemplateDraft] = useState(null);
  const requestId = searchParams.get("request") || "";
  const active = requests.find((item) => item.id === requestId) || null;
  const checks = checksState.requestId === requestId ? checksState.data : [];

  const loadData = useCallback(async () => {
    try {
      if (portal) {
        const [requestResponse, studentResponse] = await Promise.all([
          API.get("/certificates/requests/mine"),
          API.get("/certificates/students/mine"),
        ]);
        setError("");
        setRequests(requestResponse.data.data || []);
        setStudents(studentResponse.data.data || []);
      } else {
        const [requestResponse, templateResponse, overviewResponse, studentResponse, brandingResponse] = await Promise.all([
          API.get("/certificates/requests"),
          API.get("/certificates/templates"),
          API.get("/certificates/overview"),
          API.get("/students", { params: { page: 1, limit: 100, status: "active" } }),
          API.get("/certificates/branding"),
        ]);
        setError("");
        setRequests(requestResponse.data.data || []);
        setTemplates(templateResponse.data.data || []);
        setOverview(overviewResponse.data.data || {});
        setStudents(studentResponse.data.data || []);
        setBranding(brandingResponse.data.data || {});
      }
    } catch (loadError) {
      setError(loadError.response?.data?.message || "Unable to load Certificates. Please retry.");
    } finally {
      setLoading(false);
    }
  }, [portal]);

  useEffect(() => { Promise.resolve().then(loadData); }, [loadData]);

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    if (!branding.logoUrl || portal) return undefined;
    API.get(branding.logoUrl, { responseType: "blob" })
      .then((response) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(response.data);
        setBrandLogoUrl(objectUrl);
      })
      .catch((logoError) => notify.error(logoError.response?.data?.message || "Unable to load the school logo"));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [branding.logoUrl, portal]);

  useEffect(() => {
    if (requestId && requests.some((item) => item.id === requestId)) {
      API.get(`/certificates/requests/${requestId}/checks`)
        .then((response) => setChecksState({ requestId, data: response.data.data || [] }))
        .catch((checkError) => notify.error(checkError.response?.data?.message || "Unable to load certificate checks"));
    }
  }, [requests, requestId]);

  useEffect(() => {
    if (portal || tab !== "reports" || !canExport) return undefined;
    let active = true;
    API.get("/certificates/reports")
      .then((response) => { if (active) setReports(response.data.data || null); })
      .catch((reportError) => { if (active) notify.error(reportError.response?.data?.message || "Unable to load certificate reports"); });
    return () => { active = false; };
  }, [canExport, portal, tab]);

  const selectedTemplate = useMemo(() =>
    templates.find((item) => item.type === templateDraft?.type) || templateDraft || templates[0], [templateDraft, templates]);
  const studentOptions = students.map((student) => ({
    id: student._id || student.id,
    name: student.userId?.name || student.name || "Student",
    detail: [student.classId?.className, student.classId?.section, student.admissionNo].filter(Boolean).join(" · "),
  }));
  const classOptions = [...new Map(studentOptions.map((item, index) => {
    const student = students[index];
    const classId = student?.classId?._id;
    return [String(classId || ""), { id: classId, name: [student?.classId?.className, student?.classId?.section].filter(Boolean).join(" - ") }];
  }).filter(([id]) => id)).values()];

  const openRequest = (item) => {
    const next = new URLSearchParams(searchParams);
    next.set("request", item.id);
    setSearchParams(next);
  };
  const closeRequest = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("request");
    setSearchParams(next);
  };
  const submitRequest = async () => {
    setSaving(true);
    try {
      const { data } = await API.post("/certificates/requests", {
        ...form,
        ...(form.type === "transfer" && !portal ? { tcDetails } : {}),
        ...(!portal ? { directIssue: true } : {}),
      });
      if (!portal) await API.post(`/certificates/requests/${data.data.id}/issue`, {
        ...(form.type === "transfer" ? { tcDetails } : {}),
      });
      notify.success(portal ? "Certificate request submitted" : "Certificate issued");
      setFormOpen(false);
      setForm(blankForm);
      setTcDetails(blankTc);
      await loadData();
    } catch (saveError) {
      notify.error(saveError.response?.data?.message || "Unable to submit the certificate request");
    } finally {
      setSaving(false);
    }
  };

  const review = async (decision) => {
    if (!active) return;
    setSaving(true);
    try {
      await API.patch(`/certificates/requests/${active.id}/review`, {
        decision,
        remarks: decision === "reject" ? overrideReason : "",
        overrideReason,
      });
      notify.success(decision === "approve" ? "Request approved" : "Request updated");
      await loadData();
    } catch (reviewError) {
      notify.error(reviewError.response?.data?.message || "Unable to update the request");
    } finally {
      setSaving(false);
    }
  };

  const issueActive = async () => {
    if (!active) return;
    setSaving(true);
    try {
      await API.post(`/certificates/requests/${active.id}/issue`, {
        ...(active.type === "transfer" ? { tcDetails } : {}),
        overrideReason,
      });
      notify.success("Certificate issued");
      await loadData();
    } catch (issueError) {
      notify.error(issueError.response?.data?.message || "Unable to issue the certificate");
    } finally {
      setSaving(false);
    }
  };

  const download = async (item) => {
    try {
      const response = await API.get(`/certificates/requests/${item.id}/download`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${(item.certificateNo || "certificate").replace(/[^a-z0-9.-]/gi, "-")}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      notify.error(downloadError.response?.data?.message || "Unable to download certificate");
    }
  };

  const saveTemplate = async (event) => {
    event.preventDefault();
    if (!selectedTemplate) return;
    setSaving(true);
    try {
      const { data } = await API.put(`/certificates/templates/${selectedTemplate.type}`, {
        title: selectedTemplate.title,
        bodyText: selectedTemplate.bodyText,
        feeAmount: Number(selectedTemplate.feeAmount) || 0,
      });
      setTemplates((current) => current.map((item) => item.type === data.data.type ? data.data : item));
      setTemplateDraft(data.data);
      notify.success("Certificate template saved");
    } catch (saveError) {
      notify.error(saveError.response?.data?.message || "Unable to save the template");
    } finally {
      setSaving(false);
    }
  };

  const exportRegister = async () => {
    try {
      const response = await API.get("/certificates/register/export", { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "certificate-register.csv";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      notify.error(exportError.response?.data?.message || "Unable to export the certificate register");
    }
  };

  const bulkIssue = async () => {
    setSaving(true);
    try {
      const response = await API.post("/certificates/bulk", bulk, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "certificates.zip";
      anchor.click();
      URL.revokeObjectURL(url);
      setBulkOpen(false);
      await loadData();
    } catch (bulkError) {
      notify.error(bulkError.response?.data?.message || "Unable to issue certificates in bulk");
    } finally {
      setSaving(false);
    }
  };

  const reverseTransfer = async () => {
    if (!active) return;
    setSaving(true);
    try {
      await API.post(`/certificates/requests/${active.id}/reverse-leaving`, { reason: reverseReason });
      notify.success("Transfer Certificate reversal recorded");
      setReverseOpen(false);
      setReverseReason("");
      await loadData();
    } catch (reverseError) {
      notify.error(reverseError.response?.data?.message || "Unable to reverse the Transfer Certificate");
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    { field: "studentName", header: "Student", body: (item) => <button type="button" className="font-semibold text-primary-700 hover:underline" onClick={() => openRequest(item)}>{item.studentName}</button> },
    { field: "certificateNo", header: "Certificate No.", body: (item) => item.certificateNo || "—" },
    { field: "typeLabel", header: "Type" },
    { field: "requestedAt", header: "Requested", body: (item) => item.requestedAt ? new Date(item.requestedAt).toLocaleDateString() : "—" },
    { field: "status", header: "Status", body: (item) => <StatusBadge>{item.status}</StatusBadge> },
    ...(!portal ? [{ field: "download", header: "Download", body: (item) => item.status === "issued" ? <Button size="sm" variant="outline" onClick={() => download(item)}><FiDownload aria-hidden="true" /> PDF</Button> : "—" }] : []),
  ];

  const title = portal ? "Certificates" : "Certificates & TC";
  const requestTypes = portal ? PORTAL_TYPES : TYPES;
  const drawerActions = active?.status === "issued"
    ? <div className="flex flex-wrap gap-2">
      <Button onClick={() => download(active)}><FiDownload aria-hidden="true" /> Download PDF</Button>
      {!portal && active.type === "transfer" && isOrgAdmin && <Button variant="danger" onClick={() => setReverseOpen(true)}>Reverse leaving</Button>}
    </div>
    : !portal && canEdit && (
      <div className="flex flex-wrap gap-2">
        {["requested", "in_review"].includes(active?.status) && <Button variant="outline" loading={saving} onClick={() => review("approve")}>Approve</Button>}
        {active?.status === "approved" && <Button loading={saving} onClick={issueActive}>Issue certificate</Button>}
        {["requested", "in_review"].includes(active?.status) && <Button variant="danger" loading={saving} onClick={() => review("reject")}>Reject</Button>}
      </div>
    );

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title={title}
        description={portal ? "Request certificates and download issued copies." : "Review certificate requests, issue certificates, and manage the legal issue register."}
        breadcrumbs={portal ? ["Portal", "Certificates"] : ["People", "Certificates"]}
        actions={portal || !canCreate ? null : (
          <>
            <Button variant="outline" onClick={() => setBulkOpen(true)}>Bulk issue</Button>
            <Button onClick={() => { setForm(blankForm); setFormOpen(true); }}><FiPlus aria-hidden="true" /> Issue certificate</Button>
          </>
        )}
      />

      {!portal && (
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Pending requests" value={overview.pending || 0} icon={<FiFileText />} loading={loading} />
          <StatCard label="Issued this month" value={overview.issuedThisMonth || 0} icon={<FiAward />} loading={loading} />
          <StatCard label="All requests" value={overview.total || 0} icon={<FiCheckCircle />} loading={loading} />
        </div>
      )}

      {!portal && <Tabs tabs={tabs.filter((item) => item.value !== "reports" || canExport)} value={tab} onChange={setTab} />}

      {(portal || tab === "requests") && (
        <PremiumDataTable
          title={portal ? "My certificate requests" : "Certificate requests"}
          columns={columns}
          data={requests}
          loading={loading}
          error={error}
          onRetry={loadData}
          permissionModule="certificates"
          hideExport
          emptyTitle="No certificate requests"
          emptyMessage={portal ? "Submit a request when you need a school certificate." : "New requests will appear here."}
          rowActions={{ view: openRequest, canEdit: () => false, canDelete: () => false }}
          toolbarActions={portal && canCreate ? <Button onClick={() => { setForm(blankForm); setFormOpen(true); }}><FiPlus aria-hidden="true" /> Request certificate</Button> : null}
        />
      )}

      {!portal && tab === "register" && (
        <PremiumDataTable
          title="Issue register"
          subtitle="The legal record of certificates issued by this branch."
          columns={columns}
          data={requests.filter((item) => item.certificateNo)}
          loading={loading}
          error={error}
          onRetry={loadData}
          permissionModule="certificates"
          onExport={exportRegister}
          emptyTitle="No certificates issued"
          emptyMessage="Issued certificates will appear in the register."
          rowActions={{ view: openRequest, canEdit: () => false, canDelete: () => false }}
        />
      )}

      {!portal && tab === "reports" && canExport && reports && (
        <div className="space-y-4 sm:space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Pending requests" value={reports.pending || 0} icon={<FiFileText />} />
            <StatCard label="Average time to issue" value={`${reports.averageDaysToIssue || 0} days`} icon={<FiAward />} />
            <StatCard label="Issued certificate types" value={reports.byType?.length || 0} icon={<FiCheckCircle />} />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <PremiumCard className="space-y-3">
              <h2 className="font-semibold text-[var(--color-text)]">Issued per month</h2>
              {(reports.byMonth || []).map((item) => <p key={item._id} className="flex justify-between border-b border-[var(--color-border)] py-2 text-sm"><span>{item._id}</span><strong>{item.count}</strong></p>)}
              {!reports.byMonth?.length && <p className="text-sm text-muted">No certificates issued yet.</p>}
            </PremiumCard>
            <PremiumCard className="space-y-3">
              <h2 className="font-semibold text-[var(--color-text)]">Issued by type</h2>
              {(reports.byType || []).map((item) => <p key={item.type} className="flex justify-between border-b border-[var(--color-border)] py-2 text-sm"><span>{item.typeLabel}</span><strong>{item.count}</strong></p>)}
              {!reports.byType?.length && <p className="text-sm text-muted">No certificates issued yet.</p>}
            </PremiumCard>
          </div>
        </div>
      )}

      {!portal && tab === "templates" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <PremiumCard className="space-y-4">
            <h2 className="text-lg font-semibold text-[var(--color-text)]">Certificate templates</h2>
            <Select label="Certificate type" value={selectedTemplate?.type || ""} onChange={(event) => setTemplateDraft(templates.find((item) => item.type === event.target.value))}>
              {templates.map((item) => <option key={item.type} value={item.type}>{item.title}</option>)}
            </Select>
            {selectedTemplate && (
              <form className="space-y-4" onSubmit={saveTemplate}>
                <Input label="Title" value={selectedTemplate.title || ""} disabled={!isOrgAdmin} onChange={(event) => setTemplateDraft({ ...selectedTemplate, title: event.target.value })} />
                <label className="premium-field block">
                  <span className="premium-field-label mb-1.5 block">Body text</span>
                  <textarea className="premium-form-control min-h-56 w-full rounded-[var(--radius-control)] border px-3.5 py-3 text-sm" value={selectedTemplate.bodyText || ""} disabled={!isOrgAdmin} onChange={(event) => setTemplateDraft({ ...selectedTemplate, bodyText: event.target.value })} />
                  <span className="premium-field-hint mt-1.5 block">Variables use braces, for example {"{studentName}"} and {"{issueDate}"}.</span>
                </label>
                <Input label="Optional issue fee" type="number" min="0" step="0.01" value={selectedTemplate.feeAmount || 0} disabled={!isOrgAdmin} onChange={(event) => setTemplateDraft({ ...selectedTemplate, feeAmount: event.target.value })} />
                {isOrgAdmin && <Button type="submit" loading={saving}>Save template</Button>}
              </form>
            )}
          </PremiumCard>
          <PremiumCard>
            <h2 className="mb-4 text-lg font-semibold text-[var(--color-text)]">Live preview</h2>
            <article className="min-h-64 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-center sm:p-5">
              {branding.logoUrl && brandLogoUrl && <img src={brandLogoUrl} alt="" className="mx-auto mb-3 h-16 w-16 rounded-xl object-contain" />}
              <p className="font-semibold text-[var(--color-text)]">{branding.schoolName}</p>
              <h3 className="my-8 text-xl font-bold text-[var(--color-text)]">{selectedTemplate?.title}</h3>
              <p className="whitespace-pre-wrap text-left leading-7 text-muted">{String(selectedTemplate?.bodyText || "").replace(/\{([^{}]+)\}/g, "[$1]")}</p>
              <p className="mt-10 text-right text-sm text-muted">{branding.principalName}<br />Principal</p>
            </article>
          </PremiumCard>
        </div>
      )}

      <DetailDrawer
        visible={Boolean(active)}
        onHide={closeRequest}
        title={active?.studentName || "Certificate request"}
        status={active?.status}
        ariaLabel="certificate request details"
        actions={drawerActions}
      >
        {active && (
          <div className="space-y-4 p-4 sm:space-y-5 sm:p-5">
            <PremiumCard className="space-y-2">
              <h3 className="font-semibold text-[var(--color-text)]">{active.typeLabel}</h3>
              <p className="text-sm text-muted">Admission No. {active.admissionNo || "—"} · {active.className || "Class not set"}</p>
              <p className="text-sm text-muted">Reason: {active.reason || "Not provided"}</p>
              {active.certificateNo && <p className="text-sm text-muted">Certificate No. {active.certificateNo}</p>}
              {active.remarks && <p className="text-sm text-muted">Remarks: {active.remarks}</p>}
            </PremiumCard>
            {!portal && active.type === "transfer" && (
              <PremiumCard className="space-y-4">
                <h3 className="font-semibold text-[var(--color-text)]">Transfer Certificate details</h3>
                {[
                  ["dateOfLeaving", "Date of leaving", "date"],
                  ["reason", "Reason", "text"],
                  ["conduct", "Conduct", "text"],
                  ["lastClassStudied", "Last class studied", "text"],
                  ["promotionStatus", "Promotion status", "text"],
                  ["feePaidUpTo", "Fee paid up to", "text"],
                  ["remarks", "Remarks", "text"],
                ].map(([field, label, type]) => (
                  <Input key={field} label={label} type={type} value={tcDetails[field] || active.tcDetails?.[field] || ""} disabled={active.status === "issued"} onChange={(event) => setTcDetails((current) => ({ ...current, [field]: event.target.value }))} />
                ))}
                {isBranchAdmin && <Input label="Pending dues override reason" value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} />}
              </PremiumCard>
            )}
            {!portal && active.type === "transfer" && (
              <PremiumCard className="space-y-3">
                <h3 className="font-semibold text-[var(--color-text)]">Pre-approval checks</h3>
                {checks.map((check) => (
                  <div key={check.key} className="text-sm">
                    <p className="flex items-start gap-2">
                      <span className={check.passed ? "text-success" : "text-danger"} aria-hidden="true">{check.passed ? "✓" : "!"}</span>
                      <span><strong>{check.label}</strong> — {check.details}</span>
                    </p>
                    {check.pendingBooks?.length > 0 && (
                      <ul className="ml-6 mt-1 list-disc space-y-1 text-muted">
                        {check.pendingBooks.map((book) => (
                          <li key={`${book.accessionNumber}-${book.title}`}>
                            {book.title}{book.accessionNumber ? ` · ${book.accessionNumber}` : ""}{book.dueAt ? ` · due ${new Date(book.dueAt).toLocaleDateString()}` : ""}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
                {!checks.length && <p className="text-sm text-muted">Checks load when you open this request.</p>}
              </PremiumCard>
            )}
          </div>
        )}
      </DetailDrawer>

      <FormDialog
        visible={formOpen}
        onHide={() => setFormOpen(false)}
        title={portal ? "Request a certificate" : "Issue a certificate"}
        subtitle={portal ? "Your school will review this request." : "Issuing creates a numbered, verifiable PDF."}
        onSubmit={submitRequest}
        saving={saving}
        submitLabel={portal ? "Submit request" : "Create and issue"}
      >
        <div className="md:col-span-2">
          <Select label="Student" required value={form.studentId} onChange={(event) => setForm({ ...form, studentId: event.target.value })}>
            <option value="">Select a student</option>
            {studentOptions.map((student) => <option key={student.id} value={student.id}>{student.name}{student.detail ? ` · ${student.detail}` : ""}</option>)}
          </Select>
        </div>
        <Select label="Certificate type" required value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
          {requestTypes.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Input label="Reason" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} maxLength={1000} />
        {form.type === "transfer" && !portal && [
          ["dateOfLeaving", "Date of leaving", "date"],
          ["conduct", "Conduct", "text"],
          ["lastClassStudied", "Last class studied", "text"],
          ["promotionStatus", "Promotion status", "text"],
          ["feePaidUpTo", "Fee paid up to", "text"],
        ].map(([field, label, type]) => (
          <Input key={field} label={label} type={type} required value={tcDetails[field]} onChange={(event) => setTcDetails({ ...tcDetails, [field]: event.target.value })} />
        ))}
        {form.type === "transfer" && <Input label="Transfer reason" required value={tcDetails.reason} onChange={(event) => setTcDetails({ ...tcDetails, reason: event.target.value })} />}
      </FormDialog>

      <FormDialog
        visible={bulkOpen}
        onHide={() => setBulkOpen(false)}
        title="Bulk issue certificates"
        subtitle="Generate a ZIP containing one PDF per selected class student."
        onSubmit={bulkIssue}
        saving={saving}
        submitLabel="Generate ZIP"
      >
        <Select label="Class" required value={bulk.classId} onChange={(event) => setBulk({ ...bulk, classId: event.target.value })}>
          <option value="">Select a class</option>
          {classOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
        <Select label="Certificate type" required value={bulk.type} onChange={(event) => setBulk({ ...bulk, type: event.target.value })}>
          {TYPES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
      </FormDialog>

      <FormDialog visible={reverseOpen} onHide={() => setReverseOpen(false)} title="Reverse Transfer Certificate" subtitle="This cancels verification and restores the student state captured before issue." onSubmit={reverseTransfer} saving={saving} submitLabel="Reverse certificate">
        <div className="md:col-span-2"><Input label="Reason for reversal" required value={reverseReason} onChange={(event) => setReverseReason(event.target.value)} maxLength={1000} /></div>
      </FormDialog>
    </div>
  );
}
