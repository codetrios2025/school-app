import { useEffect, useRef, useState } from "react";
import { FaCamera, FaMapMarkerAlt, FaSave, FaSchool } from "react-icons/fa";
import { FiCalendar } from "react-icons/fi";
import { FiMail } from "react-icons/fi";
import API from "../services/api";
import Card from "../components/UI/Card";
import Button from "../components/UI/Button";
import Input from "../components/UI/Input";
import { EmailInput, EntityNameInput, PhoneInput } from "../components/UI/ValidatedInputs";
import Badge from "../components/UI/Badge";
import { Skeleton } from "../components/UI/Skeleton";
import PageHeader from "../components/UI/PageHeader";
import { notify } from "../utils/toast.jsx";
import { usePermission } from "../features/auth/permissions";

const initialForm = {
  schoolName: "",
  email: "",
  phone: "",
  website: "",
  address: "",
  city: "",
  state: "",
  country: "",
  postalCode: "",
  affiliationNumber: "",
  principalName: "",
  primaryColor: "#1F4F99",
  accentColor: "#D8A33A",
  mapUrl: "",
  whatsappNotificationsEnabled: false,
  weeklyOffs: { weekdays: [], nthWeekdays: [] },
};
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const fields = [
  ["schoolName", "School name", true],
  ["email", "Contact email"],
  ["phone", "Contact phone"],
  ["website", "Website"],
  ["address", "Street address"],
  ["city", "City"],
  ["state", "State / province"],
  ["country", "Country"],
  ["postalCode", "Postal code"],
  ["mapUrl", "Map location URL"],
];

export default function SchoolSettingsPage() {
  const canEditSettings = usePermission("settings", "edit");
  const [form, setForm] = useState(initialForm);
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState("");
  const [hasLogo, setHasLogo] = useState(false);
  const [signatureFile, setSignatureFile] = useState(null);
  const [sealFile, setSealFile] = useState(null);
  const [signaturePreview, setSignaturePreview] = useState("");
  const [sealPreview, setSealPreview] = useState("");
  const [hasSignature, setHasSignature] = useState(false);
  const [hasSeal, setHasSeal] = useState(false);
  const [whatsappConfigured, setWhatsappConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [emailTestMessage, setEmailTestMessage] = useState("");
  const previewRef = useRef("");
  const imagePreviewRefs = useRef({});

  useEffect(() => {
    let active = true;
    let loadedLogoUrl = "";
    const loadedImageUrls = {};
    const loadSettings = async () => {
      try {
        const response = await API.get("/school-settings");
        const settings = response.data.data || {};
        if (!active) return;
        setForm({
          ...initialForm,
          ...Object.fromEntries(
            Object.keys(initialForm).map((field) => [
              field,
              field === "whatsappNotificationsEnabled"
                ? Boolean(settings[field])
                : field === "weeklyOffs"
                  ? settings.weeklyOffs || initialForm.weeklyOffs
                : settings[field] || "",
            ]),
          ),
        });
        setHasLogo(Boolean(settings.logoUrl));
        setHasSignature(Boolean(settings.signatureUrl));
        setHasSeal(Boolean(settings.sealUrl));
        setWhatsappConfigured(Boolean(settings.whatsappConfigured));
        if (settings.logoUrl) {
          try {
            const logoResponse = await API.get(settings.logoUrl, { responseType: "blob" });
            loadedLogoUrl = URL.createObjectURL(logoResponse.data);
            if (active) {
              previewRef.current = loadedLogoUrl;
              setLogoPreview(loadedLogoUrl);
            }
          } catch (error) {
            if (active) notify.error(error.response?.data?.message || "Unable to load the school logo");
          }
        }
        for (const [asset, url, setter] of [
          ["signature", settings.signatureUrl, setSignaturePreview],
          ["seal", settings.sealUrl, setSealPreview],
        ]) {
          if (!url) continue;
          try {
            const imageResponse = await API.get(url, { responseType: "blob" });
            loadedImageUrls[asset] = URL.createObjectURL(imageResponse.data);
            if (active) {
              imagePreviewRefs.current[asset] = loadedImageUrls[asset];
              setter(loadedImageUrls[asset]);
            }
          } catch (error) {
            if (active) notify.error(error.response?.data?.message || `Unable to load school ${asset}`);
          }
        }
      } catch (error) {
        if (active) notify.error(error.response?.data?.message || "Unable to load school settings");
      } finally {
        if (active) setLoading(false);
      }
    };
    loadSettings();
    return () => {
      active = false;
      if (loadedLogoUrl) URL.revokeObjectURL(loadedLogoUrl);
      Object.values(loadedImageUrls).forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      Object.values(imagePreviewRefs.current).forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  const selectLogo = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      notify.error("Choose a JPG, PNG, or WebP logo up to 2 MB");
      return;
    }
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const preview = URL.createObjectURL(file);
    previewRef.current = preview;
    setLogoPreview(preview);
    setLogoFile(file);
  };

  const selectBrandingImage = (asset, event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      notify.error(`Choose a JPG, PNG, or WebP ${asset} image up to 2 MB`);
      return;
    }
    if (imagePreviewRefs.current[asset]) URL.revokeObjectURL(imagePreviewRefs.current[asset]);
    const preview = URL.createObjectURL(file);
    imagePreviewRefs.current[asset] = preview;
    if (asset === "signature") {
      setSignaturePreview(preview);
      setSignatureFile(file);
    } else {
      setSealPreview(preview);
      setSealFile(file);
    }
  };

  const saveSettings = async (event) => {
    event.preventDefault();
    if (!canEditSettings) return;
    if (saving) return;
    setSaving(true);
    try {
      const payload = new FormData();
      Object.entries(form).forEach(([key, value]) => payload.append(
        key,
        key === "weeklyOffs" ? JSON.stringify(value) : String(value),
      ));
      if (logoFile) payload.append("logo", logoFile);
      if (signatureFile) payload.append("signature", signatureFile);
      if (sealFile) payload.append("seal", sealFile);
      const response = await notify.promise(
        API.put("/school-settings", payload),
        {
          loading: "Saving school settings...",
          success: "School settings saved",
          error: (requestError) => requestError.response?.data?.message || "Unable to save school settings",
        },
      );
      setForm((current) => ({
        ...current,
        ...Object.fromEntries(
          Object.keys(initialForm).map((key) => [
            key,
            key === "whatsappNotificationsEnabled"
              ? Boolean(response.data.data[key])
              : key === "weeklyOffs"
                ? response.data.data.weeklyOffs || initialForm.weeklyOffs
              : response.data.data[key] || "",
          ]),
        ),
      }));
      setHasLogo(Boolean(response.data.data.logoUrl));
      setHasSignature(Boolean(response.data.data.signatureUrl));
      setHasSeal(Boolean(response.data.data.sealUrl));
      setWhatsappConfigured(Boolean(response.data.data.whatsappConfigured));
      setLogoFile(null);
      setSignatureFile(null);
      setSealFile(null);
      window.dispatchEvent(new CustomEvent("school-branding-updated", {
        detail: response.data.data,
      }));
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to save school settings");
    } finally {
      setSaving(false);
    }
  };

  const sendTestEmail = async () => {
    if (testingEmail || !canEditSettings) return;
    setTestingEmail(true);
    setEmailTestMessage("");
    try {
      const response = await notify.promise(
        API.post("/school-settings/test-email"),
        {
          loading: "Sending SMTP test email...",
          success: (result) => result.data.message || "SMTP test email sent",
          error: (requestError) => requestError.response?.data?.message || "Unable to send SMTP test email",
        },
      );
      setEmailTestMessage(response.data.message || "Test email sent.");
    } catch (error) {
      const message = error.response?.data?.message || "SMTP test email failed. Check server configuration.";
      setEmailTestMessage(message);
    } finally {
      setTestingEmail(false);
    }
  };

  if (loading) {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader
          title="School Settings"
          subtitle="Configure the school identity and contact information used in branded notifications."
          breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "School Settings"]}
        />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-48 w-full" />
      </section>
    );
  }

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="School Settings"
        subtitle="Configure the school identity and contact information used in branded notifications."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "School Settings"]}
      />

      <form onSubmit={saveSettings} className="space-y-6">
        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300"><FaSchool /></span>
            <div><h2 className="font-bold text-slate-950 dark:text-white">School identity</h2><p className="text-sm text-slate-500">The name and logo appear on school email notices.</p></div>
          </div>
          <div className="grid gap-5 md:grid-cols-[180px_minmax(0,1fr)]">
            <label className="premium-file-dropzone flex cursor-pointer flex-col items-center justify-center gap-2 text-center">
              <span className="flex h-24 w-full items-center justify-center overflow-hidden rounded-lg bg-white dark:bg-slate-900">
                {logoPreview ? <img src={logoPreview} alt="School logo preview" className="max-h-full max-w-full object-contain" /> : <FaSchool className="text-4xl text-[var(--color-muted)]" />}
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--color-primary)]"><FaCamera /> {hasLogo ? "Change logo" : "Upload logo"}</span>
              <span className="text-xs text-[var(--color-muted)]">JPG, PNG, WebP · Max 2 MB</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={selectLogo} disabled={!canEditSettings} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              {fields.slice(0, 4).map(([field, label, required]) => {
                const FieldInput = field === "schoolName"
                  ? EntityNameInput
                  : field === "email" ? EmailInput : field === "phone" ? PhoneInput : Input;
                return (
                  <FieldInput
                  key={field}
                  label={`${label}${required ? " *" : ""}`}
                  required={required}
                  disabled={!canEditSettings}
                  maxLength={field === "schoolName" ? 100 : 300}
                  type={field === "email" ? "email" : field === "website" ? "url" : "text"}
                  value={form[field]}
                  onChange={(event) => setForm((current) => ({ ...current, [field]: event.target.value }))}
                  />
                );
              })}
            </div>
          </div>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="font-bold text-[var(--color-text)]">Certificate and ID card branding</h2>
            <p className="text-sm text-muted">These branch settings appear on certificates and ID cards.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Affiliation number"
              maxLength={100}
              disabled={!canEditSettings}
              value={form.affiliationNumber}
              onChange={(event) => setForm((current) => ({ ...current, affiliationNumber: event.target.value }))}
            />
            <Input
              label="Principal name"
              maxLength={100}
              disabled={!canEditSettings}
              value={form.principalName}
              onChange={(event) => setForm((current) => ({ ...current, principalName: event.target.value }))}
            />
            <Input
              label="Primary card color"
              type="color"
              disabled={!canEditSettings}
              value={form.primaryColor}
              onChange={(event) => setForm((current) => ({ ...current, primaryColor: event.target.value }))}
            />
            <Input
              label="Accent card color"
              type="color"
              disabled={!canEditSettings}
              value={form.accentColor}
              onChange={(event) => setForm((current) => ({ ...current, accentColor: event.target.value }))}
            />
            {[
              ["signature", "Principal signature", signaturePreview, hasSignature],
              ["seal", "School seal", sealPreview, hasSeal],
            ].map(([asset, label, preview, configured]) => (
              <label key={asset} className="premium-file-dropzone flex cursor-pointer items-center gap-3 p-3">
                <span className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--color-app-bg)]">
                  {preview
                    ? <img src={preview} alt={`${label} preview`} className="max-h-full max-w-full object-contain" />
                    : <FaSchool className="text-2xl text-[var(--color-muted)]" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--color-text)]">{configured ? `Change ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`}</span>
                  <span className="text-xs text-muted">JPG, PNG, WebP · Max 2 MB</span>
                </span>
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => selectBrandingImage(asset, event)} disabled={!canEditSettings} />
              </label>
            ))}
          </div>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300"><FiCalendar aria-hidden="true" /></span>
            <div>
              <h2 className="font-bold text-slate-950 dark:text-white">Weekly off days</h2>
              <p className="text-sm text-slate-500">Attendance is blocked on configured off days unless an administrator records an override reason.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {weekdays.map((day, weekday) => (
              <label key={day} className="flex items-center gap-2 text-sm text-[var(--color-text)]">
                <input
                  type="checkbox"
                  checked={form.weeklyOffs.weekdays.includes(weekday)}
                  disabled={!canEditSettings}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    weeklyOffs: {
                      ...current.weeklyOffs,
                      weekdays: event.target.checked
                        ? [...current.weeklyOffs.weekdays, weekday]
                        : current.weeklyOffs.weekdays.filter((item) => item !== weekday),
                    },
                  }))}
                />
                Every {day}
              </label>
            ))}
          </div>
          <div className="mt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-text)]">Nth weekday off</h3>
                <p className="mt-1 text-xs text-muted">For example, the 2nd and 4th Saturday.</p>
              </div>
              {canEditSettings && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForm((current) => ({
                    ...current,
                    weeklyOffs: {
                      ...current.weeklyOffs,
                      nthWeekdays: [...current.weeklyOffs.nthWeekdays, { weekday: 6, occurrence: 2 }],
                    },
                  }))}
                >
                  Add nth weekday
                </Button>
              )}
            </div>
            {form.weeklyOffs.nthWeekdays.map((item, index) => (
              <div key={`${item.weekday}-${item.occurrence}-${index}`} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <select
                  aria-label={`Off weekday ${index + 1}`}
                  value={item.weekday}
                  disabled={!canEditSettings}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    weeklyOffs: {
                      ...current.weeklyOffs,
                      nthWeekdays: current.weeklyOffs.nthWeekdays.map((entry, entryIndex) =>
                        entryIndex === index ? { ...entry, weekday: Number(event.target.value) } : entry),
                    },
                  }))}
                  className="premium-form-control rounded-[var(--radius-control)] border px-3 py-2 text-sm"
                >
                  {weekdays.map((day, weekday) => <option key={day} value={weekday}>{day}</option>)}
                </select>
                <select
                  aria-label={`Off weekday occurrence ${index + 1}`}
                  value={item.occurrence}
                  disabled={!canEditSettings}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    weeklyOffs: {
                      ...current.weeklyOffs,
                      nthWeekdays: current.weeklyOffs.nthWeekdays.map((entry, entryIndex) =>
                        entryIndex === index ? { ...entry, occurrence: Number(event.target.value) } : entry),
                    },
                  }))}
                  className="premium-form-control rounded-[var(--radius-control)] border px-3 py-2 text-sm"
                >
                  {[1, 2, 3, 4, 5].map((occurrence) => <option key={occurrence} value={occurrence}>{occurrence}th</option>)}
                </select>
                {canEditSettings && (
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`Remove off weekday ${index + 1}`}
                    onClick={() => setForm((current) => ({
                      ...current,
                      weeklyOffs: {
                        ...current.weeklyOffs,
                        nthWeekdays: current.weeklyOffs.nthWeekdays.filter((_entry, entryIndex) => entryIndex !== index),
                      },
                    }))}
                  >
                    Remove
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300"><FaMapMarkerAlt /></span>
            <div><h2 className="font-bold text-slate-950 dark:text-white">Contact & location</h2><p className="text-sm text-slate-500">Contact details are added to notification email footers.</p></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.slice(5).map(([field, label]) => (
              <div key={field} className={field === "mapUrl" ? "sm:col-span-2" : ""}>
                <Input
                  label={label}
                  maxLength={field === "mapUrl" ? 1000 : 500}
                  type={field === "mapUrl" ? "url" : "text"}
                  value={form[field]}
                  onChange={(event) => setForm((current) => ({ ...current, [field]: event.target.value }))}
                  placeholder={field === "mapUrl" ? "https://maps.google.com/..." : ""}
                />
              </div>
            ))}
          </div>
          <label className="premium-field mt-5 block">
            <span className="premium-field-label">Street address</span>
            <textarea
              value={form.address}
              disabled={!canEditSettings}
              onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
              maxLength={500}
              rows={3}
              className="premium-form-control mt-1.5 w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm"
            />
          </label>
          {form.mapUrl && <a href={form.mapUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex text-sm font-semibold text-primary-700 dark:text-primary-300">Open configured school location</a>}
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-bold text-slate-950 dark:text-white">Messaging channels</h2>
            <Badge variant={whatsappConfigured ? "success" : "warning"}>{whatsappConfigured ? "Twilio configured" : "Twilio not configured"}</Badge>
          </div>
          <label className="mt-4 flex items-start gap-3">
            <input type="checkbox" checked={form.whatsappNotificationsEnabled} disabled={!canEditSettings || (!whatsappConfigured && !form.whatsappNotificationsEnabled)} onChange={(event) => setForm((current) => ({ ...current, whatsappNotificationsEnabled: event.target.checked }))} className="mt-1 h-4 w-4 rounded border-slate-300 accent-primary-600 disabled:cursor-not-allowed disabled:opacity-50" />
            <span><span className="block text-sm font-bold text-slate-800 dark:text-slate-200">Allow WhatsApp notifications</span><span className="mt-1 block text-sm text-slate-500">{!whatsappConfigured ? "Twilio credentials are not configured on the server." : "Authorized staff may select WhatsApp as an additional delivery channel."}</span></span>
          </label>
          {!whatsappConfigured && form.whatsappNotificationsEnabled && (
            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">WhatsApp cannot be enabled until server Twilio credentials are configured.</p>
          )}
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300"><FiMail aria-hidden="true" /></span>
              <div>
                <h2 className="font-bold text-slate-950 dark:text-white">Email delivery</h2>
                <p className="mt-1 text-sm text-slate-500">Send a test message to the email address on your administrator account. SMTP credentials are configured on the server.</p>
                {emailTestMessage && <p role="status" className="mt-2 text-sm text-[var(--color-text)]">{emailTestMessage}</p>}
              </div>
            </div>
            {canEditSettings && (
              <Button type="button" onClick={sendTestEmail} loading={testingEmail} disabled={testingEmail}>
                <FiMail aria-hidden="true" /> Send test email
              </Button>
            )}
          </div>
        </Card>

        <div className="flex justify-end">
          {canEditSettings && <Button type="submit" loading={saving}><FaSave /> {saving ? "Saving..." : "Save school settings"}</Button>}
        </div>
      </form>
    </section>
  );
}
