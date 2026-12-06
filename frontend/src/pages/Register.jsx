import { useState } from "react";
import { useFormik } from "formik";
import * as Yup from "yup";
import { FaEnvelope, FaLock, FaUser, FaChevronDown } from "react-icons/fa";
import { FiEye, FiEyeOff } from "react-icons/fi";
import { Link } from "react-router-dom";
import API from "../services/api";
import AuthLayout from "../components/AuthLayout";
import { notify } from "../utils/toast.jsx";
import IconButton from "../components/UI/IconButton";
import { EmailInput, NameInput } from "../components/UI/ValidatedInputs";
import styles from "../components/AuthLayout.module.css";

export default function Register() {
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const formik = useFormik({
    initialValues: { name: "", email: "", password: "", role: "teacher" },
    validationSchema: Yup.object({
      name: Yup.string().matches(/^[\p{L} .'-]{2,60}$/u, "Name must be 2–60 characters and use letters, spaces, periods, apostrophes, or hyphens").required("Name is required"),
      email: Yup.string().email("Enter a valid email address").required("Email is required"),
      password: Yup.string().min(6, "Use at least 6 characters").required("Password is required"),
      role: Yup.string().oneOf(["teacher"], "Portal accounts are created by the school").required(),
    }),
    onSubmit: async (values) => {
      setError("");
      try {
        await notify.promise(
          API.post("/auth/register", values),
          {
            loading: "Creating your account...",
            success: "Your account has been created.",
            error: (requestError) => requestError.response?.data?.message || "Unable to create your account. Please try again.",
          },
          { errorTitle: "Registration failed" },
        );
      } catch (err) {
        const message = err.response?.data?.message || "Unable to create your account. Please try again.";
        setError(message);
        notify.error(message, "Registration failed");
      }
    },
  });

  const fieldError = (name) =>
    formik.touched[name] && formik.errors[name] ? `${name}-error` : undefined;

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Join your school community with a few details."
      footer={
        <p className={styles.formFooterText}>
          Already have an account?{" "}
          <Link className={styles.textLink} to="/">Sign in</Link>
        </p>
      }
    >
      <form className={styles.form} onSubmit={formik.handleSubmit} noValidate>
        {error && (
          <div className={styles.inlineError} role="alert">
            {error}
          </div>
        )}

        <div className={styles.registerGrid}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="register-name">Full name <span className={styles.requiredMarker}>*</span></label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon} aria-hidden="true"><FaUser /></span>
              <NameInput
                id="register-name"
                label={null}
                aria-label="Full name"
                autoComplete="name"
                placeholder="Your name"
                className={styles.input}
                name="name"
                value={formik.values.name}
                error={formik.touched.name ? formik.errors.name : undefined}
                onBlur={formik.handleBlur}
                onChange={(event) => {
                  formik.setFieldValue("name", event.target.value);
                  if (error) setError("");
                }}
              />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="register-email">Email address <span className={styles.requiredMarker}>*</span></label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon} aria-hidden="true"><FaEnvelope /></span>
              <EmailInput
                id="register-email"
                label={null}
                aria-label="Email address"
                autoComplete="email"
                placeholder="you@school.edu"
                className={styles.input}
                name="email"
                value={formik.values.email}
                error={formik.touched.email ? formik.errors.email : undefined}
                onBlur={formik.handleBlur}
                onChange={(event) => {
                  formik.setFieldValue("email", event.target.value);
                  if (error) setError("");
                }}
              />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="register-password">Password <span className={styles.requiredMarker}>*</span></label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon} aria-hidden="true"><FaLock /></span>
              <input
                id="register-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="At least 6 characters"
                className={`${styles.input} ${styles.inputWithAction}`}
                aria-invalid={Boolean(fieldError("password"))}
                aria-describedby={fieldError("password")}
                {...formik.getFieldProps("password")}
                onChange={(event) => {
                  formik.handleChange(event);
                  if (error) setError("");
                }}
              />
              <IconButton
                icon={showPassword ? <FiEyeOff aria-hidden="true" /> : <FiEye aria-hidden="true" />}
                aria-label={showPassword ? "Hide password" : "Show password"}
                variant="default"
                size="sm"
                className={`${styles.passwordToggle} auth-password-toggle`}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
              />
            </div>
            {fieldError("password") && (
              <span id="password-error" className={styles.fieldError}>{formik.errors.password}</span>
            )}
          </div>

          <p className="text-sm text-slate-500">Public registration is for teachers. Student and parent portal accounts are created by the school.</p>
        </div>

        <button type="submit" className={styles.primaryButton} disabled={formik.isSubmitting}>
          {formik.isSubmitting ? "Creating account..." : "Create account"}
        </button>
      </form>
    </AuthLayout>
  );
}
