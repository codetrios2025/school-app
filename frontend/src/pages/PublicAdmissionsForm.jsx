import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { FiCheckCircle } from "react-icons/fi";
import API from "../services/api";
import { Button, Card, EmailInput, Input, NameInput, PhoneInput, Select } from "../components/UI";

const blank = {
  childName: "",
  dateOfBirth: "",
  gender: "other",
  classApplyingFor: "",
  parentName: "",
  phone: "",
  email: "",
  message: "",
  captchaAnswer: "",
};
const friendlyError = (error) => {
  if (error.response?.status === 404) return "This school's enquiry link is not active right now.";
  if (error.response?.status >= 500) return "We couldn't load this form. Please try again later.";
  return error.response?.data?.message || "We couldn't send your enquiry. Please check your details and try again.";
};
const initials = (name = "") => name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "S";
const publicAssetUrl = (path) =>
  `${API.defaults.baseURL.replace(/\/+$/, "")}/${String(path || "").replace(/^\/+/, "")}`;

export default function PublicAdmissionsForm() {
  const { schoolSlug } = useParams();
  const [searchParams] = useSearchParams();
  const [branchId, setBranchId] = useState(searchParams.get("branchId") || "");
  const [school, setSchool] = useState(null);
  const [captcha, setCaptcha] = useState(null);
  const [form, setForm] = useState(blank);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submittedReference, setSubmittedReference] = useState("");
  const [error, setError] = useState("");
  const [inactive, setInactive] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [logoFailed, setLogoFailed] = useState(false);

  const loadForm = useCallback(async () => {
    setLoading(true);
    setError("");
    setInactive(false);
    try {
      const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
      const [schoolResponse, captchaResponse] = await Promise.all([
        API.get(`/admissions/public/${encodeURIComponent(schoolSlug)}${query}`),
        API.get(`/admissions/public/${encodeURIComponent(schoolSlug)}/captcha${query}`),
      ]);
      setSchool(schoolResponse.data.data);
      setLogoFailed(false);
      setBranchId(schoolResponse.data.data.branch.id);
      setCaptcha(captchaResponse.data.data);
    } catch (loadError) {
      setInactive(loadError.response?.status === 404);
      setError(friendlyError(loadError));
    } finally {
      setLoading(false);
    }
  }, [branchId, schoolSlug]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => active && loadForm());
    return () => { active = false; };
  }, [loadForm]);

  const updateField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: "" }));
  };

  const validate = () => {
    const errors = {};
    if (form.childName.trim().length < 2) errors.childName = "Enter the child's name.";
    if (!form.dateOfBirth || new Date(form.dateOfBirth) >= new Date()) errors.dateOfBirth = "Enter a valid date of birth.";
    if (!form.classApplyingFor) errors.classApplyingFor = "Choose a class.";
    if (form.parentName.trim().length < 2) errors.parentName = "Enter a parent or guardian name.";
    if (!/^(?:\+91)?\d{10}$/.test(form.phone.trim())) errors.phone = "Enter a valid 10-digit phone number.";
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) errors.email = "Enter a valid email address.";
    if (!form.captchaAnswer.trim()) errors.captchaAnswer = "Answer the CAPTCHA to continue.";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!captcha || !validate()) return;
    setSaving(true);
    setSubmitError("");
    try {
      const response = await API.post(`/admissions/public/${encodeURIComponent(schoolSlug)}/enquiries`, {
        ...form,
        branchId,
        source: "website",
        captchaToken: captcha.token,
      });
      setSubmittedReference(response.data.data?.reference || "");
      setForm(blank);
      setFieldErrors({});
    } catch (submitError) {
      setSubmitError(friendlyError(submitError));
      await loadForm();
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <main className="flex min-h-screen items-center justify-center bg-[var(--color-app-bg)] p-4"><p role="status" className="text-muted">Loading school enquiry form…</p></main>;
  }
  if (error || !school) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--color-app-bg)] p-4">
        <Card className="w-full max-w-lg p-6 text-center">
          <h1 className="text-xl font-semibold text-[var(--color-text)]">{inactive ? "Link not active" : "Enquiry form unavailable"}</h1>
          <p className="mt-2 text-sm text-muted">{error || "This school does not have a public enquiry form."}</p>
          {inactive
            ? <p className="mt-3 text-sm text-muted">Please contact the school directly for admissions information.</p>
            : <Button className="mt-4" variant="outline" onClick={loadForm}>Try again</Button>}
        </Card>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--color-app-bg)] px-3 py-5 font-[var(--font-body)] sm:px-6 sm:py-8">
      <div className="mx-auto max-w-[640px] space-y-4 sm:space-y-5">
        <Card className="p-5 text-center sm:p-7">
          {school.logoUrl && !logoFailed
            ? <img src={publicAssetUrl(school.logoUrl)} alt={`${school.name} logo`} onError={() => setLogoFailed(true)} className="mx-auto mb-3 h-[72px] w-[72px] rounded-xl object-contain" />
            : <div aria-label={`${school.name} initials`} className="mx-auto mb-4 flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-xl font-semibold text-[var(--color-primary)]">{initials(school.name)}</div>}
          <h1 className="text-2xl font-bold text-[var(--color-text)]">{school.name}</h1>
          <p className="mt-1 text-sm text-muted">Admission enquiry</p>
        </Card>
        {submittedReference ? (
          <Card className="p-6 py-10 text-center sm:p-8">
            <FiCheckCircle className="mx-auto h-12 w-12 text-success" aria-hidden="true" />
            <h2 className="mt-4 text-xl font-semibold text-[var(--color-text)]">Thank you for your enquiry</h2>
            <p className="mt-2 text-sm text-muted">We will contact you soon</p>
            <p className="mt-5 text-sm text-muted">Reference number</p>
            <p className="mt-1 font-semibold text-[var(--color-text)]">{submittedReference}</p>
          </Card>
        ) : (
          <Card className="p-5 sm:p-8">
            <form onSubmit={submit} noValidate className="space-y-5 sm:space-y-6">
              {school.branches.length > 1 && (
                <Select label="Branch" value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                  {school.branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              )}
              <section className="space-y-3 sm:space-y-4">
                <h2 className="text-lg font-semibold text-[var(--color-text)]">Child details</h2>
                <NameInput label="Child's full name" required error={fieldErrors.childName} value={form.childName} onChange={(event) => updateField("childName", event.target.value)} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="Date of birth" type="date" required error={fieldErrors.dateOfBirth} value={form.dateOfBirth} onChange={(event) => updateField("dateOfBirth", event.target.value)} />
                  <Select label="Gender" value={form.gender} onChange={(event) => updateField("gender", event.target.value)}>
                    <option value="other">Other</option><option value="female">Female</option><option value="male">Male</option>
                  </Select>
                </div>
                <Select label="Class applying for" required error={fieldErrors.classApplyingFor} value={form.classApplyingFor} onChange={(event) => updateField("classApplyingFor", event.target.value)}>
                  <option value="">Choose class</option>
                  {school.classes.map((item) => <option key={item._id} value={item._id}>{item.className}{item.section ? `-${item.section}` : ""}</option>)}
                </Select>
              </section>
              <section className="space-y-3 sm:space-y-4">
                <h2 className="text-lg font-semibold text-[var(--color-text)]">Parent details</h2>
                <NameInput label="Parent / guardian name" required error={fieldErrors.parentName} value={form.parentName} onChange={(event) => updateField("parentName", event.target.value)} />
                <PhoneInput label="Parent phone" required error={fieldErrors.phone} value={form.phone} onChange={(event) => updateField("phone", event.target.value)} />
                <EmailInput label="Parent email" error={fieldErrors.email} value={form.email} onChange={(event) => updateField("email", event.target.value)} />
              </section>
              <section className="space-y-3 sm:space-y-4">
                <h2 className="text-lg font-semibold text-[var(--color-text)]">Message</h2>
                <label className="block text-sm font-medium text-[var(--color-text)]" htmlFor="enquiry-message">Message (optional)</label>
                <textarea id="enquiry-message" rows="4" maxLength="2000" value={form.message} onChange={(event) => updateField("message", event.target.value)} className="w-full rounded-control border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-accent)]" />
              </section>
              <div className="space-y-2">
                <Input label={`CAPTCHA: ${captcha?.question || ""}`} required inputMode="numeric" error={fieldErrors.captchaAnswer} value={form.captchaAnswer} onChange={(event) => updateField("captchaAnswer", event.target.value)} />
                <Button type="button" variant="outline" onClick={loadForm}>Refresh CAPTCHA</Button>
              </div>
              {submitError && <p role="alert" className="text-sm text-danger">{submitError}</p>}
              <Button type="submit" className="w-full" loading={saving} disabled={!captcha}>Send enquiry</Button>
            </form>
          </Card>
        )}
        {(school.phone || school.email) && (
          <footer className="mt-5 text-center text-sm text-muted">
            {school.phone && <a className="mx-2 underline" href={`tel:${school.phone}`}>{school.phone}</a>}
            {school.email && <a className="mx-2 underline" href={`mailto:${school.email}`}>{school.email}</a>}
          </footer>
        )}
      </div>
    </main>
  );
}
