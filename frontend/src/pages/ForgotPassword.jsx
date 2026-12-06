import { useState } from "react";
import { Link } from "react-router-dom";
import { FaEnvelope } from "react-icons/fa";
import API from "../services/api";
import AuthLayout from "../components/AuthLayout";
import { notify } from "../utils/toast.jsx";
import styles from "../components/AuthLayout.module.css";
import { EmailInput } from "../components/UI/ValidatedInputs";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!email.trim()) {
      notify.error("Email is required");
      return;
    }

    setError("");
    setLoading(true);
    try {
      await notify.promise(
        API.post("/auth/forgot-password", { email }),
        {
          loading: "Sending reset link...",
          success: "Reset link sent to your email",
          error: (requestError) => requestError.response?.data?.message || "Unable to send the reset link",
        },
      );
      setEmail("");
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to send the reset link";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Forgot password"
      subtitle="Enter your email and we’ll send you a reset link."
      footer={<p className={styles.formFooterText}><Link className={styles.textLink} to="/">Back to sign in</Link></p>}
    >
      <form className={styles.form} onSubmit={handleSubmit}>
        {error && <div className={styles.inlineError} role="alert">{error}</div>}
        <div className={styles.field}>
          <label className={styles.label} htmlFor="forgot-email">Email address <span className={styles.requiredMarker}>*</span></label>
          <div className={styles.inputWrap}>
            <span className={styles.inputIcon} aria-hidden="true"><FaEnvelope /></span>
            <EmailInput
              id="forgot-email"
              label={null}
              aria-label="Email address"
              autoComplete="email"
              required
              error={error && !/sent|success/i.test(error) ? error : undefined}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (error) setError("");
              }}
              placeholder="you@school.edu"
              className={styles.input}
            />
          </div>
        </div>
        <button type="submit" className={styles.primaryButton} disabled={loading}>
          {loading ? "Sending..." : "Send reset link"}
        </button>
      </form>
    </AuthLayout>
  );
}
