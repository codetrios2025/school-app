import { useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import API from "../services/api";
import Card from "../components/UI/Card";
import Input from "../components/UI/Input";
import Button from "../components/UI/Button";
import { notify } from "../utils/toast.jsx";
import { passwordChanged } from "../features/auth/authSlice";

export default function ChangePassword({ platform = false }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [form, setForm] = useState({ currentPassword: "", oldPassword: "", newPassword: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await notify.promise(
        API.post(
          platform ? "/platform/auth/change-password" : "/auth/change-password",
          platform
            ? { currentPassword: form.currentPassword, newPassword: form.newPassword }
            : form,
        ),
        {
          loading: "Updating password...",
          success: "Password updated",
          error: (requestError) => requestError.response?.data?.message || "Unable to update password",
        },
      );
      setForm({ currentPassword: "", oldPassword: "", newPassword: "" });
      dispatch(passwordChanged());
      navigate(platform ? "/platform/dashboard" : "/dashboard", { replace: true });
    } catch (requestError) {
      setError(requestError.response?.data?.message || "Unable to update password. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="min-h-full bg-slate-50 p-4 sm:p-6 lg:p-8 dark:bg-slate-950">
      <Card as="form" onSubmit={handleSubmit} className="mx-auto max-w-lg p-5 sm:p-6">
        <h1 className="text-page-title font-bold text-slate-950 dark:text-white">Change {platform ? "platform " : ""}password</h1>
        <p className="mt-1 text-sm text-slate-500">
          {platform
            ? "Choose at least 10 characters with uppercase, lowercase, a number, and a symbol."
            : "Update the password for your account."}
        </p>
        {error && <p role="alert" className="mt-4 rounded-lg bg-danger/10 p-3 text-sm text-danger">{error}</p>}
        <div className="mt-5 space-y-4">
          <Input
            label="Current password"
            type="password"
            autoComplete="current-password"
            required
            value={platform ? form.currentPassword : form.oldPassword}
            onChange={(event) => setForm((current) => ({
              ...current,
              [platform ? "currentPassword" : "oldPassword"]: event.target.value,
            }))}
          />
          <Input
            label="New password"
            type="password"
            autoComplete="new-password"
            minLength={platform ? 10 : 8}
            maxLength={platform ? 72 : 128}
            pattern={platform ? "(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[^A-Za-z0-9]).{10,}" : undefined}
            required
            value={form.newPassword}
            onChange={(event) => setForm((current) => ({ ...current, newPassword: event.target.value }))}
          />
        </div>
        <div className="mt-5 flex justify-end"><Button type="submit" loading={saving}>{saving ? "Updating..." : "Update password"}</Button></div>
      </Card>
    </section>
  );
}
