import { useState } from "react";
import API from "../services/api";
import Card from "../components/UI/Card";
import Input from "../components/UI/Input";
import Button from "../components/UI/Button";
import { notify } from "../utils/toast.jsx";

export default function ChangePassword() {
  const [form, setForm] = useState({ oldPassword: "", newPassword: "" });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await notify.promise(
        API.post("/auth/change-password", form),
        {
          loading: "Updating password...",
          success: "Password updated",
          error: (requestError) => requestError.response?.data?.message || "Unable to update password",
        },
      );
      setForm({ oldPassword: "", newPassword: "" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="min-h-full bg-slate-50 p-4 sm:p-6 lg:p-8 dark:bg-slate-950">
      <Card as="form" onSubmit={handleSubmit} className="mx-auto max-w-lg p-5 sm:p-6">
        <h1 className="text-page-title font-bold text-slate-950 dark:text-white">Change password</h1>
        <p className="mt-1 text-sm text-slate-500">Update the password for your account.</p>
        <div className="mt-5 space-y-4">
          <Input label="Current password" type="password" required value={form.oldPassword} onChange={(event) => setForm((current) => ({ ...current, oldPassword: event.target.value }))} />
          <Input label="New password" type="password" required value={form.newPassword} onChange={(event) => setForm((current) => ({ ...current, newPassword: event.target.value }))} />
        </div>
        <div className="mt-5 flex justify-end"><Button type="submit" loading={saving}>{saving ? "Updating..." : "Update password"}</Button></div>
      </Card>
    </section>
  );
}
