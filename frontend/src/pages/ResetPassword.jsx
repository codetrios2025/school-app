import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { FaLock } from "react-icons/fa";
import { FiEye, FiEyeOff } from "react-icons/fi";
import API from "../services/api";
import AuthLayout from "../components/AuthLayout";
import { notify } from "../utils/toast.jsx";
import IconButton from "../components/UI/IconButton";
import styles from "../components/AuthLayout.module.css";

export default function ResetPassword() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [form, setForm] = useState({ password: "", confirmPassword: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!form.password) {
      notify.error("Password is required");
      return;
    }
    if (form.password.length < 6) {
      notify.error("Use at least 6 characters");
      return;
    }
    if (form.password !== form.confirmPassword) {
      notify.error("Passwords do not match");
      return;
    }

    setError("");
    setLoading(true);
    try {
      await notify.promise(
        API.post(`/auth/reset-password/${token}`, { password: form.password }),
        {
          loading: "Resetting password...",
          success: "Password reset successfully",
          error: (requestError) => requestError.response?.data?.message || "Unable to reset password",
        },
      );
      setTimeout(() => navigate("/"), 1500);
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to reset password";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Reset password"
      subtitle="Choose a new password for your account."
      footer={<p className={styles.formFooterText}><button type="button" className={styles.textButton} onClick={() => navigate("/")}>Back to sign in</button></p>}
    >
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {error && <div className={styles.inlineError} role="alert">{error}</div>}
        <div className={styles.field}>
          <label className={styles.label} htmlFor="reset-password">New password <span className={styles.requiredMarker}>*</span></label>
          <div className={styles.inputWrap}>
            <span className={styles.inputIcon} aria-hidden="true"><FaLock /></span>
            <input
              id="reset-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={form.password}
              onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
              placeholder="At least 6 characters"
              className={`${styles.input} ${styles.inputWithAction}`}
            />
            <IconButton
              icon={showPassword ? <FiEyeOff aria-hidden="true" /> : <FiEye aria-hidden="true" />}
              aria-label={showPassword ? "Hide password" : "Show password"}
              variant="default"
              size="sm"
              className={`${styles.passwordToggle} auth-password-toggle`}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((value) => !value)}
            />
          </div>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="reset-confirm-password">Confirm password <span className={styles.requiredMarker}>*</span></label>
          <div className={styles.inputWrap}>
            <span className={styles.inputIcon} aria-hidden="true"><FaLock /></span>
            <input
              id="reset-confirm-password"
              type={showConfirm ? "text" : "password"}
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={(event) => setForm((current) => ({ ...current, confirmPassword: event.target.value }))}
              placeholder="Re-enter your password"
              className={`${styles.input} ${styles.inputWithAction}`}
            />
            <IconButton
              icon={showConfirm ? <FiEyeOff aria-hidden="true" /> : <FiEye aria-hidden="true" />}
              aria-label={showConfirm ? "Hide password" : "Show password"}
              variant="default"
              size="sm"
              className={`${styles.passwordToggle} auth-password-toggle`}
              aria-pressed={showConfirm}
              onClick={() => setShowConfirm((value) => !value)}
            />
          </div>
        </div>
        <button type="submit" className={styles.primaryButton} disabled={loading}>
          {loading ? "Updating..." : "Reset password"}
        </button>
      </form>
    </AuthLayout>
  );
}
