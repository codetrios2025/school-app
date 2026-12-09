import { useCallback, useEffect, useMemo, useState } from "react";
import { FiBell, FiFileText, FiMail, FiMessageSquare, FiRefreshCw, FiSend } from "react-icons/fi";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import API from "../services/api";
import {
  Button,
  Card,
  EmptyState,
  FormDialog,
  Input,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
} from "../components/UI";
import { notify } from "../utils/toast.jsx";

const tabs = [
  { value: "announcements", label: "Announcements" },
  { value: "compose", label: "Compose" },
  { value: "templates", label: "Templates" },
  { value: "delivery", label: "Delivery Log" },
  { value: "alerts", label: "Alert Settings" },
  { value: "providers", label: "Provider Settings" },
];
const channels = ["email", "sms", "whatsapp"];
const alertLabel = (key) => key === "admission_enquiry_received_staff"
  ? "New enquiry received (staff)"
  : key === "leave_request_submitted"
    ? "Leave request submitted"
    : key === "leave_request_approved"
      ? "Leave request approved"
      : key === "leave_request_rejected"
        ? "Leave request rejected"
        : key.replace(/_/g, " ");
const initialForm = {
  title: "",
  body: "",
  category: "announcement",
  audienceType: "all",
  role: "parents",
  classId: "",
  studentIds: [],
  channels: [],
  scheduledAt: "",
  status: "scheduled",
};
const errorMessage = (error) => error.response?.data?.message || "Unable to load Communication data. Check your connection and retry.";
const classLabel = (item) => `${item.className || "Class"}${item.section ? `-${item.section}` : ""}`;

export default function CommunicationPage() {
  const { user } = useSelector((state) => state.auth);
  const location = useLocation();
  const navigate = useNavigate();
  const canManageProviders = ["Org Admin", "Branch Admin"].includes(user?.roleName);
  const visibleTabs = useMemo(() => tabs.filter((item) =>
    (item.value !== "providers" && item.value !== "alerts" && item.value !== "templates") || canManageProviders), [canManageProviders]);
  const [tab, setTab] = useState("announcements");
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [deliveryLogs, setDeliveryLogs] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [providerSettings, setProviderSettings] = useState({});
  const [quota, setQuota] = useState({});
  const [form, setForm] = useState(initialForm);
  const [studentSearch, setStudentSearch] = useState("");
  const [studentResults, setStudentResults] = useState([]);
  const [recipientPreview, setRecipientPreview] = useState(null);
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState("");
  const [deliveryChannelFilter, setDeliveryChannelFilter] = useState("");
  const [templateDialog, setTemplateDialog] = useState(false);
  const [templateEditingId, setTemplateEditingId] = useState("");
  const [templateForm, setTemplateForm] = useState({ name: "", channel: "email", subject: "", body: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [classResponse, announcementResponse, templateResponse, logResponse, alertResponse, providerResponse, quotaResponse] = await Promise.all([
        API.get("/communication/classes"),
        API.get("/communication/announcements"),
        API.get("/communication/templates"),
        API.get("/communication/delivery-log"),
        API.get("/communication/alerts"),
        canManageProviders ? API.get("/communication/providers") : Promise.resolve({ data: { data: { providerMode: "mock" } } }),
        API.get("/communication/quota"),
      ]);
      setClasses(classResponse.data.data || []);
      setAnnouncements(announcementResponse.data.data || []);
      setTemplates(templateResponse.data.data || []);
      setDeliveryLogs(logResponse.data.data || []);
      setAlerts(alertResponse.data.data || []);
      setProviderSettings(providerResponse.data.data || {});
      setQuota(quotaResponse.data.data || {});
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [canManageProviders]);

  useEffect(() => {
    const timer = window.setTimeout(loadData, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  useEffect(() => {
    const prefill = location.state?.eventCompose;
    if (!prefill) return;
    const timer = window.setTimeout(() => {
      setForm((current) => ({
        ...current,
        title: prefill.title || "",
        body: prefill.body || "",
        audienceType: prefill.audienceType || "all",
        role: prefill.role || "parents",
        classId: prefill.classId || "",
        channels: [],
      }));
      setTab("compose");
      navigate(location.pathname, { replace: true, state: null });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [location.pathname, location.state, navigate]);

  useEffect(() => {
    if (form.audienceType !== "selected" || studentSearch.trim().length < 2) {
      return undefined;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const response = await API.get("/communication/audience/students", { params: { q: studentSearch.trim() } });
        if (active) setStudentResults(response.data.data || []);
      } catch (searchError) {
        if (active) notify.error(searchError);
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [form.audienceType, studentSearch]);

  const selectedTemplate = useMemo(() => templates.find((item) => String(item._id) === String(form.templateId)), [form.templateId, templates]);
  const filteredDeliveryLogs = useMemo(() => deliveryLogs.filter((log) =>
    (!deliveryStatusFilter || log.status === deliveryStatusFilter) &&
    (!deliveryChannelFilter || log.channel === deliveryChannelFilter)), [
    deliveryChannelFilter,
    deliveryLogs,
    deliveryStatusFilter,
  ]);
  const audience = useMemo(() => {
    if (form.audienceType === "class") {
      const selectedClass = classes.find((item) => String(item._id) === String(form.classId));
      return { type: "class", classId: form.classId, section: selectedClass?.section || "" };
    }
    if (form.audienceType === "selected") return { type: "selected", studentIds: form.studentIds };
    if (form.audienceType === "role") return { type: "role", role: form.role };
    return { type: "all" };
  }, [classes, form.audienceType, form.classId, form.role, form.studentIds]);

  const preview = async () => {
    try {
      const response = await API.post("/communication/audience/preview", { audience, channels: form.channels });
      setRecipientPreview(response.data.data);
    } catch (previewError) {
      notify.error(previewError);
    }
  };

  const submitAnnouncement = async (event) => {
    const data = new FormData(event.currentTarget);
    data.set("audience", JSON.stringify(audience));
    data.set("channels", JSON.stringify(form.channels));
    data.set("status", form.status);
    if (form.scheduledAt) data.set("scheduledAt", new Date(form.scheduledAt).toISOString());
    const title = String(data.get("title") || "").trim();
    const body = String(data.get("body") || "").trim();
    if (!title || !body) {
      notify.error("Enter a title and message.");
      return;
    }
    let previewResult = recipientPreview;
    if (!previewResult) {
      try {
        const response = await API.post("/communication/audience/preview", { audience, channels: form.channels });
        previewResult = response.data.data;
      } catch (previewError) {
        notify.error(previewError);
        return;
      }
    }
    if (!previewResult.recipientCount) {
      notify.warning("This audience has no recipients.");
      return;
    }
    if (previewResult.recipientCount >= 100 && !window.confirm(`Send to ${previewResult.recipientCount} recipients?`)) return;
    setSaving(true);
    try {
      await API.post("/communication/announcements", data, { headers: { "Content-Type": "multipart/form-data" } });
      notify.success("Announcement queued.");
      setForm(initialForm);
      setRecipientPreview(null);
      await loadData();
      setTab("announcements");
    } catch (sendError) {
      notify.error(sendError);
    } finally {
      setSaving(false);
    }
  };

  const saveTemplate = async () => {
    setSaving(true);
    try {
      if (templateEditingId) await API.put(`/communication/templates/${templateEditingId}`, templateForm);
      else await API.post("/communication/templates", templateForm);
      setTemplateDialog(false);
      setTemplateEditingId("");
      setTemplateForm({ name: "", channel: "email", subject: "", body: "" });
      await loadData();
      notify.success("Template saved.");
    } catch (saveError) {
      notify.error(saveError);
    } finally {
      setSaving(false);
    }
  };

  const editTemplate = (template) => {
    setTemplateEditingId(template._id);
    setTemplateForm({
      name: template.name,
      channel: template.channel,
      subject: template.subject || "",
      body: template.body,
    });
    setTemplateDialog(true);
  };

  const deleteTemplate = async (template) => {
    if (!window.confirm(`Delete the ${template.name} template?`)) return;
    try {
      await API.delete(`/communication/templates/${template._id}`);
      notify.success("Template deleted.");
      await loadData();
    } catch (deleteError) {
      notify.error(deleteError);
    }
  };

  const saveAlerts = async () => {
    setSaving(true);
    try {
      await API.put("/communication/alerts", { alerts });
      notify.success("Alert settings saved.");
      await loadData();
    } catch (saveError) {
      notify.error(saveError);
    } finally {
      setSaving(false);
    }
  };

  const saveProviders = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      setSaving(true);
      await API.put("/communication/providers", values);
      notify.success("Provider settings saved.");
      await loadData();
    } catch (saveError) {
      notify.error(saveError);
    } finally {
      setSaving(false);
    }
  };

  const retryDelivery = async (id) => {
    try {
      await API.post(`/communication/delivery-log/${id}/retry`);
      notify.success("Delivery retry queued.");
      await loadData();
    } catch (retryError) {
      notify.error(retryError);
    }
  };

  const sendTest = async (channel) => {
    try {
      const response = await API.post("/communication/providers/test", { channel });
      notify.info(response.data.data?.message || "Test message submitted.");
    } catch (testError) {
      notify.error(testError);
    }
  };

  const downloadAttachment = async (announcement) => {
    try {
      const response = await API.get(`/communication/announcements/${announcement._id}/attachment`, { responseType: "blob" });
      const objectUrl = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = announcement.attachment.originalName || "announcement-attachment";
      anchor.click();
      URL.revokeObjectURL(objectUrl);
    } catch (downloadError) {
      notify.error(downloadError);
    }
  };

  const toggleChannel = (channel) => setForm((current) => ({
    ...current,
    channels: current.channels.includes(channel)
      ? current.channels.filter((item) => item !== channel)
      : [...current.channels, channel],
  }));

  return (
    <main className="space-y-6">
      <PageHeader
        title="Communication"
        description="Create school announcements, configure automatic alerts, and monitor message delivery."
        breadcrumbs={["Dashboard", "Communication"]}
        actions={<Button variant="outline" onClick={loadData}><FiRefreshCw aria-hidden="true" /> Refresh</Button>}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        {Object.entries(quota).map(([channel, usage]) => (
          <Card key={channel} className="p-4">
            <p className="text-sm font-medium capitalize text-muted">{channel} usage this month</p>
            <p className="mt-1 text-lg font-semibold text-[var(--color-text)]">
              {usage.used} / {usage.limit == null ? "Unlimited" : usage.limit}
            </p>
          </Card>
        ))}
      </div>
      <Tabs tabs={visibleTabs} value={tab} onChange={setTab} />
      {loading ? (
        <Card className="space-y-3 p-6"><Skeleton className="h-7 w-48" /><Skeleton className="h-24 w-full" /></Card>
      ) : error ? (
        <Card className="p-6" role="alert">
          <p className="font-semibold text-danger">{error}</p>
          <Button className="mt-4" onClick={loadData}>Retry</Button>
        </Card>
      ) : (
        <>
          {tab === "announcements" && (
            <Card className="overflow-hidden">
              {announcements.length ? (
                <div className="divide-y divide-[var(--color-border)]">
                  {announcements.map((announcement) => (
                    <article key={announcement._id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <h2 className="font-semibold text-[var(--color-text)]">{announcement.title}</h2>
                        <p className="mt-1 line-clamp-2 text-sm text-muted">{announcement.body}</p>
                        <p className="mt-2 text-xs text-muted">
                          {announcement.audience?.type || "Audience"} · {new Date(announcement.createdAt).toLocaleString()}
                        </p>
                        {announcement.attachment?.filename && <Button className="mt-2" size="sm" variant="outline" onClick={() => downloadAttachment(announcement)}>Download attachment</Button>}
                      </div>
                      <StatusBadge>{announcement.status}</StatusBadge>
                    </article>
                  ))}
                </div>
              ) : <EmptyState icon={<FiBell />} title="No announcements yet" description="Compose a message to reach your school community." action={<Button onClick={() => setTab("compose")}>Compose announcement</Button>} />}
            </Card>
          )}

          {tab === "compose" && (
            <Card className="p-5">
              <form className="grid gap-5 lg:grid-cols-2" onSubmit={(event) => { event.preventDefault(); submitAnnouncement(event); }}>
                <div className="space-y-4">
                  <Input name="title" label="Title *" required maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
                  <Select label="Notice type" name="category" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
                    <option value="announcement">Announcement</option>
                    <option value="holiday">Holiday</option>
                    <option value="school_notice">School notice</option>
                  </Select>
                  <label className="premium-field block">
                    <span className="premium-field-label mb-1.5 block">Message *</span>
                    <textarea name="body" required maxLength={10000} rows={7} value={form.body} onChange={(event) => setForm({ ...form, body: event.target.value })} className="premium-form-control w-full rounded-[var(--radius-control)] border px-3.5 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary-500" />
                  </label>
                  <Select label="Audience" value={form.audienceType} onChange={(event) => setForm({ ...form, audienceType: event.target.value, classId: "", studentIds: [] })}>
                    <option value="all">Everyone in this branch</option>
                    <option value="role">Role</option>
                    <option value="class">Class</option>
                    <option value="selected">Selected students</option>
                  </Select>
                  {form.audienceType === "role" && (
                    <Select label="Role" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
                      {["parents", "students", "teachers", "staff"].map((role) => <option key={role} value={role}>{role[0].toUpperCase() + role.slice(1)}</option>)}
                    </Select>
                  )}
                  {form.audienceType === "class" && (
                    <Select label="Class and section" required value={form.classId} onChange={(event) => setForm({ ...form, classId: event.target.value })}>
                      <option value="">Select class</option>
                      {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>)}
                    </Select>
                  )}
                  {form.audienceType === "selected" && (
                    <div className="space-y-2">
                      <Input label="Search students" value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Name, email, admission or roll number" />
                      <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-[var(--color-border)] p-2">
                        {(form.audienceType === "selected" && studentSearch.trim().length >= 2 ? studentResults : []).map((student) => (
                          <label key={student.id} className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm hover:bg-[var(--color-app-bg)]">
                            <input type="checkbox" checked={form.studentIds.includes(student.id)} onChange={(event) => setForm((current) => ({ ...current, studentIds: event.target.checked ? [...current.studentIds, student.id] : current.studentIds.filter((id) => id !== student.id) }))} />
                            <span>{student.name}<small className="ml-2 text-muted">{student.detail}</small></span>
                          </label>
                        ))}
                        {!(form.audienceType === "selected" && studentSearch.trim().length >= 2 && studentResults.length) && <p className="p-2 text-sm text-muted">Search for a student to add.</p>}
                      </div>
                    </div>
                  )}
                </div>
                <div className="space-y-4">
                  <Select label="Template" value={form.templateId || ""} onChange={(event) => {
                    const template = templates.find((item) => String(item._id) === event.target.value);
                    setForm((current) => ({ ...current, templateId: event.target.value, body: template?.body || current.body, title: template?.subject || current.title }));
                  }}>
                    <option value="">Write message manually</option>
                    {templates.map((template) => <option key={template._id} value={template._id}>{template.name} ({template.channel})</option>)}
                  </Select>
                  {selectedTemplate && <div className="rounded-lg bg-[var(--color-app-bg)] p-3 text-xs text-muted">
                    <p>Preview: {selectedTemplate.body.replaceAll("{studentName}", "Student name").replaceAll("{className}", "Class").replaceAll("{date}", "Date").replaceAll("{amount}", "Amount").replaceAll("{schoolName}", "School name")}</p>
                    <p className="mt-1">Variables: {"{studentName}"}, {"{className}"}, {"{date}"}, {"{amount}"}, {"{schoolName}"}</p>
                  </div>}
                  <fieldset>
                    <legend className="premium-field-label mb-2">Channels</legend>
                    <div className="flex flex-wrap gap-3">
                      {channels.map((channel) => (
                        <label key={channel} className="inline-flex items-center gap-2 text-sm capitalize">
                          <input type="checkbox" checked={form.channels.includes(channel)} onChange={() => toggleChannel(channel)} />
                          {channel === "email" ? <FiMail /> : <FiMessageSquare />} {channel}
                        </label>
                      ))}
                    </div>
                    <p className="mt-1 text-xs text-muted">In-app notification is always included.</p>
                  </fieldset>
                  <Input label="Attachment (PDF, JPG, PNG, WebP; up to 10 MB)" name="attachment" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" />
                  <Input label="Schedule" name="scheduledAt" type="datetime-local" value={form.scheduledAt} onChange={(event) => setForm({ ...form, scheduledAt: event.target.value })} />
                  <Select label="Send status" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
                    <option value="scheduled">Send now / schedule</option>
                    <option value="draft">Save draft</option>
                  </Select>
                  <div className="rounded-lg bg-[var(--color-app-bg)] p-3 text-sm">
                    <p>Recipients: {recipientPreview?.recipientCount ?? "Preview required"}</p>
                    {recipientPreview && <p className="mt-1 text-muted">{Object.entries(recipientPreview.channelCounts).filter(([, count]) => count).map(([channel, count]) => `${channel}: ${count}`).join(" · ")}</p>}
                    <Button className="mt-3" type="button" variant="outline" onClick={preview}>Preview recipients</Button>
                  </div>
                  <div className="flex justify-end">
                    <Button type="submit" loading={saving}><FiSend aria-hidden="true" /> {form.status === "draft" ? "Save draft" : "Send announcement"}</Button>
                  </div>
                </div>
              </form>
            </Card>
          )}

          {tab === "templates" && (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] p-4">
                <h2 className="font-semibold">Message templates</h2>
                <Button onClick={() => { setTemplateEditingId(""); setTemplateForm({ name: "", channel: "email", subject: "", body: "" }); setTemplateDialog(true); }}>Add template</Button>
              </div>
              {templates.length ? <div className="divide-y divide-[var(--color-border)]">
                {templates.map((template) => <article key={template._id} className="p-4">
                  <div className="flex items-center justify-between gap-2"><h3 className="font-medium">{template.name}</h3><div className="flex items-center gap-2"><StatusBadge>{template.channel}</StatusBadge><Button size="sm" variant="outline" onClick={() => editTemplate(template)}>Edit</Button>{!template.isSystem && <Button size="sm" variant="danger" onClick={() => deleteTemplate(template)}>Delete</Button>}</div></div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{template.body}</p>
                </article>)}
              </div> : <EmptyState icon={<FiFileText />} title="No message templates yet" description="Add a template to reuse messages, or refresh to load organization defaults." action={<Button variant="outline" onClick={loadData}>Retry</Button>} />}
            </Card>
          )}

          {tab === "delivery" && (
            <Card className="overflow-x-auto">
              <div className="flex flex-wrap gap-3 p-4">
                <Select label="Status" value={deliveryStatusFilter} onChange={(event) => setDeliveryStatusFilter(event.target.value)}>
                  <option value="">All statuses</option>
                  {["queued", "delivered", "failed"].map((status) => <option key={status} value={status}>{status}</option>)}
                </Select>
                <Select label="Channel" value={deliveryChannelFilter} onChange={(event) => setDeliveryChannelFilter(event.target.value)}>
                  <option value="">All channels</option>
                  {["inApp", ...channels].map((channel) => <option key={channel} value={channel}>{channel}</option>)}
                </Select>
              </div>
              {filteredDeliveryLogs.length ? <table className="w-full min-w-[700px] text-left text-sm">
                <thead><tr className="border-b border-[var(--color-border)] text-muted"><th className="p-3">Recipient</th><th className="p-3">Channel</th><th className="p-3">Message</th><th className="p-3">Status</th><th className="p-3">Attempts</th><th className="p-3">Action</th></tr></thead>
                <tbody>{filteredDeliveryLogs.map((log) => <tr key={log._id} className="border-b border-[var(--color-border)] last:border-0">
                  <td className="p-3">{log.recipientName || log.recipientAddress || "Recipient"}</td><td className="p-3 capitalize">{log.channel}</td><td className="max-w-xs truncate p-3">{log.content}</td>                  <td className="p-3"><StatusBadge>{log.status}</StatusBadge>{log.error && <p className="mt-1 text-xs text-danger">{log.error}</p>}{log.info && <p className="mt-1 text-xs text-info">{log.info}</p>}</td><td className="p-3">{log.attempts} / {log.retryCount}</td><td className="p-3">{log.status === "failed" && <Button size="sm" variant="outline" onClick={() => retryDelivery(log._id)}>Retry</Button>}</td>
                </tr>)}</tbody>
              </table> : <EmptyState icon={<FiFileText />} title="No delivery records" description="Queued and sent communications will appear here." />}
            </Card>
          )}

          {tab === "alerts" && (
            alerts.length ? <Card className="divide-y divide-[var(--color-border)] p-4">
              {alerts.map((alert, index) => <section key={alert.key} className="flex flex-col gap-3 py-4 first:pt-0 md:flex-row md:items-center md:justify-between">
                <div><h2 className="font-medium">{alertLabel(alert.key)}</h2><Input label="Message template" value={alert.body} onChange={(event) => setAlerts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, body: event.target.value } : item))} /></div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={alert.enabled} onChange={(event) => setAlerts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, enabled: event.target.checked } : item))} /> Enabled</label>
                  {channels.map((channel) => <label key={channel} className="flex items-center gap-1 text-xs capitalize"><input type="checkbox" checked={alert.channels.includes(channel)} onChange={(event) => setAlerts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, channels: event.target.checked ? [...item.channels, channel] : item.channels.filter((value) => value !== channel) } : item))} />{channel}</label>)}
                </div>
              </section>)}
              <div className="flex justify-end pt-4"><Button loading={saving} onClick={saveAlerts}>Save alert settings</Button></div>
            </Card> : <Card className="p-6"><EmptyState icon={<FiBell />} title="No alert settings yet" description="Default alert settings are created automatically. Refresh to try loading them again." action={<Button variant="outline" onClick={loadData}>Retry</Button>} /></Card>
          )}

          {tab === "providers" && canManageProviders && (
            <Card className="p-5">
              <p className="mb-4 rounded-lg bg-info/10 p-3 text-sm text-info">
                Provider mode: {providerSettings.providerMode || "mock"}. When an external provider is not configured, test deliveries use the mock provider.
              </p>
              <form className="grid gap-4 md:grid-cols-2" onSubmit={saveProviders}>
                <Input label="Email from name" name="emailFromName" defaultValue={providerSettings.emailFromName} />
                <Input label="Email from address" name="emailFrom" type="email" defaultValue={providerSettings.emailFrom} />
                <Input label="SMTP host" name="smtpHost" defaultValue={providerSettings.smtpHost} />
                <Input label="SMTP port" name="smtpPort" type="number" defaultValue={providerSettings.smtpPort} />
                <Input label="SMTP username" name="smtpUsername" defaultValue={providerSettings.smtpUsername} />
                <Input label="SMTP password" name="smtpPassword" type="password" autoComplete="new-password" />
                <Input label="SMS sender ID" name="smsSenderId" defaultValue={providerSettings.smsSenderId} />
                <Input label="DLT entity ID" name="dltEntityId" defaultValue={providerSettings.dltEntityId} />
                <Input label="SMS template ID" name="smsTemplateId" defaultValue={providerSettings.smsTemplateId} />
                <Input label="SMS account SID" name="smsAccountSid" />
                <Input label="SMS auth token" name="smsAuthToken" type="password" autoComplete="new-password" />
                <Input label="WhatsApp sender" name="whatsappFrom" defaultValue={providerSettings.whatsappFrom} />
                <Input label="WhatsApp template ID" name="whatsappTemplateId" defaultValue={providerSettings.whatsappTemplateId} />
                <div className="flex flex-wrap gap-2 md:col-span-2">
                  <Button type="submit" loading={saving}>Save provider settings</Button>
                  {channels.map((channel) => <Button key={channel} type="button" variant="outline" onClick={() => sendTest(channel)}>Send test {channel}</Button>)}
                </div>
              </form>
            </Card>
          )}
        </>
      )}

      <FormDialog
        visible={templateDialog}
        onHide={() => setTemplateDialog(false)}
        title={templateEditingId ? "Edit message template" : "Add message template"}
        subtitle="Use {studentName}, {className}, {date}, {amount}, and {schoolName} as variables."
        saving={saving}
        submitLabel="Save template"
        onSubmit={saveTemplate}
      >
        <Input label="Template name *" required value={templateForm.name} onChange={(event) => setTemplateForm({ ...templateForm, name: event.target.value })} />
        <Select label="Channel" value={templateForm.channel} onChange={(event) => setTemplateForm({ ...templateForm, channel: event.target.value })}>
          {channels.map((channel) => <option key={channel} value={channel}>{channel}</option>)}
        </Select>
        <Input label="Subject" value={templateForm.subject} onChange={(event) => setTemplateForm({ ...templateForm, subject: event.target.value })} />
        <Input label="Message *" required value={templateForm.body} onChange={(event) => setTemplateForm({ ...templateForm, body: event.target.value })} />
      </FormDialog>
    </main>
  );
}
