import { useState, useRef, useEffect } from "react";
import { FaEnvelope } from "react-icons/fa";
import styles from "../../AuthLayout.module.css";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState({});
  const emailRef = useRef(null);

  useEffect(() => {
    emailRef.current?.focus();
  }, []);


  const handleSubmit = (e) => {
    e.preventDefault();
    let newErrors = {};
    if (!email.trim()) {
      newErrors.email = "Please enter your username or email";
    }
    setErrors(newErrors);
  };

  return (
    <div className={styles.forgotPasswordWrap}>
      <h2>Reset your password</h2>
      <p className={styles.forgotDescription}>Please enter your email address to reset your password.</p>
      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="forgot-email">Email address</label>
          <div className={styles.inputWrap}>
            <span className={styles.inputIcon} aria-hidden="true"><FaEnvelope /></span>
            <input
            id="forgot-email"
            type="email"
            autoComplete="email"
            ref={emailRef}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setErrors((prev) => ({ ...prev, email: "" }));
            }}
            placeholder="you@school.edu"
            className={styles.input}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "forgot-email-error" : undefined}
          />
          </div>
          {errors.email && <span id="forgot-email-error" className={styles.fieldError}>{errors.email}</span>}
        </div>
        <button type="submit" className={styles.primaryButton}>Send reset link</button>
      </form>
    </div>
  );
}