import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { FaBell, FaBullhorn, FaEnvelope, FaPaperPlane, FaUsers, FaWhatsapp } from "react-icons/fa";
import API from "../services/api";
import Card from "../components/UI/Card";
import Button from "../components/UI/Button";
import Input from "../components/UI/Input";
import Select from "../components/UI/Select";
import Badge from "../components/UI/Badge";
import { Skeleton } from "../components/UI/Skeleton";
import PageHeader from "../components/UI/PageHeader";
import { notify } from "../utils/toast.jsx";

const initialForm = { title: "", message: "", target: "all_students", classId: "", recipientId: "" };

export default function NotificationPage() {
  const user = useSelector((state) => state.auth.user);
  const isAdmin = user?.role === "admin";
  const [form, setForm] = useState(initialForm);
  const [classes, setClasses] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [channels, setChannels] = useState(["email"]);
  const [settings, setSettings] = useState({ schoolName: "School", whatsappNotificationsEnabled: false, whatsappConfigured: false });
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [sending, setSending] = useState(false);
  const [deliveryResult, setDeliveryResult] = useState(null);

  const classRequired = form.target === "class" || (!isAdmin && form.target === "individual");
  const selectedRecipient = useMemo(() => recipients.find((recipient) => recipient.id === form.recipientId), [recipients, form.recipientId]);
  const whatsappAvailable = settings.whatsappNotificationsEnabled && settings.whatsappConfigured;

  useEffect(() => {
    let active = true;
    Promise.all([
      API.get("/notifications/classes"),
      API.get(isAdmin ? "/school-settings" : "/school-settings/branding"),
    ])
      .then(([classResponse, settingsResponse]) => {
        if (!active) return;
        setClasses(classResponse.data.data || []);
        setSettings({
          schoolName: settingsResponse.data.data?.schoolName || "School",
          whatsappNotificationsEnabled: Boolean(settingsResponse.data.data?.whatsappNotificationsEnabled),
          whatsappConfigured: Boolean(settingsResponse.data.data?.whatsappConfigured),
        });
        if (!isAdmin) setForm((current) => ({ ...current, target: "class" }));
      })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Unable to load notification settings and classes");
      })
      .finally(() => {
        if (active) setLoadingOptions(false);
      });
    return () => { active = false; };
  }, [isAdmin]);

  useEffect(() => {
    if (form.target !== "individual" || (classRequired && !form.classId)) return undefined;
    let active = true;
    setLoadingRecipients(true);
    const timeoutId = setTimeout(() => {
      API.get("/notifications/recipients", { params: { ...(form.classId && { classId: form.classId }), search: recipientSearch } })
        .then((response) => {
          if (!active) return;
          const options = response.data.data || [];
          setRecipients(options);
          setForm((current) => current.recipientId && options.some((recipient) => recipient.id === current.recipientId) ? current : { ...current, recipientId: "" });
        })
        .catch((error) => {
          if (active) { setRecipients([]); notify.error(error.response?.data?.message || "Unable to load notification recipients"); }
        })
        .finally(() => { if (active) setLoadingRecipients(false); });
    }, 250);
    return () => { active = false; clearTimeout(timeoutId); };
  }, [form.target, form.classId, classRequired, recipientSearch]);

  const toggleChannel = (channel) => setChannels((current) => current.includes(channel) ? current.filter((value) => value !== channel) : [...current, channel]);
  const send = async (event) => {
    event.preventDefault();
    if (sending) return;
    if (!form.title.trim() || !form.message.trim()) return notify.error("Add a notification title and message");
    if (classRequired && !form.classId) return notify.error("Select a class");
    if (form.target === "individual" && !form.recipientId) return notify.error("Select an individual recipient");
    setSending(true); setDeliveryResult(null);
    try {
      const response = await notify.promise(
        API.post("/notifications", { ...form, title: form.title.trim(), message: form.message.trim(), channels: ["inApp", ...channels] }),
        {
          loading: "Sending notification...",
          success: (result) => {
            const summary = result.data.data?.deliverySummary || {};
            const partial = ["email", "whatsapp"].some((channel) =>
              summary[channel]?.failed || summary[channel]?.unavailable);
            return partial
              ? { type: "info", message: result.data.message || "Delivered in-app." }
              : result.data.message || "Notification sent";
          },
          error: (requestError) => requestError.response?.data?.message || "Unable to send notification",
        },
      );
      setDeliveryResult(response.data.data?.deliverySummary ? { ...response.data.data.deliverySummary, channels: response.data.data.channels || [] } : null);
      setForm({ ...initialForm, target: isAdmin ? initialForm.target : "class" });
      setChannels(["email"]);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to send notification");
    } finally {
      setSending(false);
    }
  };

  if (loadingOptions) {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader
          title="Notifications"
          subtitle="Send dashboard, email, and WhatsApp messages."
          breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Notifications"]}
        />
        <Skeleton className="h-96 w-full" />
      </section>
    );
  }
  const targetOptions = isAdmin
    ? [["all_students", "All students and linked parents"], ["all_teachers", "All teachers"], ["class", "Students in one class"], ["individual", "One individual"]]
    : [["class", "All students in an assigned class"], ["individual", "One student in an assigned class"]];

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Notifications"
        subtitle="Send dashboard, email, and WhatsApp messages."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Notifications"]}
        actions={<Link to="/notification-history"><Button variant="outline">View sent history</Button></Link>}
      />

      <form onSubmit={send} className="space-y-5">
        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300"><FaBullhorn /></span><div><h2 className="font-bold text-slate-950 dark:text-white">Compose notification</h2><p className="text-sm text-slate-500">Dashboard alerts are saved even if external delivery is unavailable.</p></div></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Audience" value={form.target} onChange={(event) => { const target = event.target.value; setRecipients([]); setRecipientSearch(""); setForm((current) => ({ ...current, target, classId: "", recipientId: "" })); }}>
              {targetOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
            {classRequired && (
              <Select label="Class and section" required value={form.classId} onChange={(event) => { setRecipients([]); setRecipientSearch(""); setForm((current) => ({ ...current, classId: event.target.value, recipientId: "" })); }}>
                <option value="">Select a class</option>{classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} - {schoolClass.section}</option>)}
              </Select>
            )}
            {form.target === "individual" && (
              <div className="sm:col-span-2 grid gap-3">
                <Input label="Search recipients" type="search" maxLength={100} value={recipientSearch} onChange={(event) => { setRecipientSearch(event.target.value); setRecipients([]); setLoadingRecipients(true); }} placeholder="Name, email, admission number, or roll number" />
                <Select label="Individual recipient" required value={form.recipientId} onChange={(event) => setForm((current) => ({ ...current, recipientId: event.target.value }))} disabled={loadingRecipients || recipients.length === 0}>
                  <option value="">{loadingRecipients ? "Loading recipients..." : "Select recipient"}</option>{recipients.map((recipient) => <option key={recipient.id} value={recipient.id}>{recipient.name} · {recipient.role}{recipient.detail ? ` · ${recipient.detail}` : ""}</option>)}
                </Select>
                {selectedRecipient && <p className="text-xs text-slate-500">The in-app notification is delivered to the selected {selectedRecipient.role}.</p>}
              </div>
            )}
            <div className="sm:col-span-2"><Input label="Subject *" required maxLength={160} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="e.g. Fee submission reminder" /></div>
            <label className="premium-field block md:col-span-2">
              <span className="premium-field-label mb-1.5 block">Message <span className="premium-required-marker">*</span></span>
              <textarea required maxLength={10000} rows={7} value={form.message} onChange={(event) => setForm((current) => ({ ...current, message: event.target.value }))} placeholder="Write a clear message..." className="premium-form-control mt-1.5 w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm" />
              <span className="premium-field-hint mt-1 block text-right">{form.message.length}/10,000</span>
            </label>
          </div>
        </Card>

        <Card className="p-5 sm:p-6">
          <h2 className="font-bold text-slate-950 dark:text-white">Delivery channels</h2>
          <p className="mt-1 text-sm text-slate-500">In-app alerts are always included.</p>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {[
              { key: "inApp", label: "Dashboard", icon: <FaBell />, selected: true, disabled: true },
              { key: "email", label: "Email", icon: <FaEnvelope />, selected: channels.includes("email"), disabled: false },
              { key: "whatsapp", label: "WhatsApp", icon: <FaWhatsapp />, selected: channels.includes("whatsapp"), disabled: !whatsappAvailable },
            ].map((channel) => (
              <label key={channel.key} className={`flex items-start gap-3 rounded-xl border p-4 ${channel.disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"} ${channel.selected ? "border-primary-300 bg-primary-50/60 dark:border-primary-800 dark:bg-primary-950/30" : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"}`}>
                <input type="checkbox" checked={channel.selected} disabled={channel.disabled} readOnly={channel.key === "inApp"} onChange={() => channel.key !== "inApp" && toggleChannel(channel.key)} className="mt-1 h-4 w-4 accent-primary-600" />
                <span><span className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-200">{channel.icon} {channel.label}</span><span className="mt-1 block text-xs text-slate-500">{channel.key === "inApp" ? "Always included" : channel.key === "email" ? "School-branded email" : whatsappAvailable ? "Valid international mobile required" : "Disabled or not configured"}</span></span>
              </label>
            ))}
          </div>
        </Card>

        {deliveryResult && (
          <Card className="p-5"><h2 className="font-bold text-slate-950 dark:text-white">Delivery summary</h2><div className="mt-3 grid gap-3 sm:grid-cols-2">{["email", "whatsapp"].filter((channel) => deliveryResult.channels.includes(channel)).map((channel) => <div key={channel} className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950/50"><p className="text-sm font-bold capitalize">{channel}</p><p className="mt-1 text-sm text-slate-500">{deliveryResult[channel].sent} sent · {deliveryResult[channel].failed} failed · {deliveryResult[channel].unavailable} unavailable</p></div>)}</div></Card>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-500">Sending as <strong className="text-slate-700 dark:text-slate-200">{user?.name}</strong> · {settings.schoolName}</p><Button type="submit" disabled={sending || loadingRecipients || (classRequired && !classes.length)} loading={sending}><FaPaperPlane /> {sending ? "Sending..." : "Send notification"}</Button></div>
      </form>
      {isAdmin && <Link to="/school-settings" className="inline-flex items-center gap-2 text-sm font-semibold text-primary-700 dark:text-primary-300"><FaUsers /> Configure school contact details and WhatsApp</Link>}
    </section>
  );
}
