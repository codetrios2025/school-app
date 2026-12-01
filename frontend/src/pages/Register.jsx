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
import styles from "../components/AuthLayout.module.css";

export default function Register() {
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const formik = useFormik({
    initialValues: { name: "", email: "", password: "", role: "" },
    validationSchema: Yup.object({
      name: Yup.string().required("Name is required"),
      email: Yup.string().email("Enter a valid email address").required("Email is required"),
      password: Yup.string().min(6, "Use at least 6 characters").required("Password is required"),
      role: Yup.string().required("Select your role"),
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
              <input
                id="register-name"
                type="text"
                autoComplete="name"
                placeholder="Your name"
                className={styles.input}
                aria-invalid={Boolean(fieldError("name"))}
                aria-describedby={fieldError("name")}
                {...formik.getFieldProps("name")}
                onChange={(event) => {
                  formik.handleChange(event);
                  if (error) setError("");
                }}
              />
            </div>
            {fieldError("name") && (
              <span id="name-error" className={styles.fieldError}>{formik.errors.name}</span>
            )}
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="register-email">Email address <span className={styles.requiredMarker}>*</span></label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon} aria-hidden="true"><FaEnvelope /></span>
              <input
                id="register-email"
                type="email"
                autoComplete="email"
                placeholder="you@school.edu"
                className={styles.input}
                aria-invalid={Boolean(fieldError("email"))}
                aria-describedby={fieldError("email")}
                {...formik.getFieldProps("email")}
                onChange={(event) => {
                  formik.handleChange(event);
                  if (error) setError("");
                }}
              />
            </div>
            {fieldError("email") && (
              <span id="email-error" className={styles.fieldError}>{formik.errors.email}</span>
            )}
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

          <div className={styles.field}>
            <label className={styles.label} htmlFor="register-role">Your role <span className={styles.requiredMarker}>*</span></label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon} aria-hidden="true"><FaUser /></span>
              <select
                id="register-role"
                className={`${styles.input} ${styles.select}`}
                aria-invalid={Boolean(fieldError("role"))}
                aria-describedby={fieldError("role")}
                {...formik.getFieldProps("role")}
              >
                <option value="">Select role</option>
                <option value="student">Student</option>
                <option value="teacher">Teacher</option>
                <option value="parent">Parent</option>
              </select>
              <span className={`${styles.inputIcon} ${styles.selectIcon}`} aria-hidden="true">
                <FaChevronDown />
              </span>
            </div>
            {fieldError("role") && (
              <span id="role-error" className={styles.fieldError}>{formik.errors.role}</span>
            )}
          </div>
        </div>

        <button type="submit" className={styles.primaryButton} disabled={formik.isSubmitting}>
          {formik.isSubmitting ? "Creating account..." : "Create account"}
        </button>
      </form>
    </AuthLayout>
  );
}
