import { useState } from "react";
import { useFormik } from "formik";
import * as Yup from "yup";
import { FaEnvelope, FaLock } from "react-icons/fa";
import { FiEye, FiEyeOff } from "react-icons/fi";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import API from "../services/api";
import AuthLayout from "../components/AuthLayout";
import { loginSuccess } from "../features/auth/authSlice";
import { notify } from "../utils/toast.jsx";
import IconButton from "../components/UI/IconButton";
import { EmailInput } from "../components/UI/ValidatedInputs";
import styles from "../components/AuthLayout.module.css";

export default function Login() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");

  const formik = useFormik({
    initialValues: { email: "", password: "" },
    validationSchema: Yup.object({
      email: Yup.string().email("Enter a valid email address").required("Email is required"),
      password: Yup.string().required("Password is required"),
    }),
    onSubmit: async (values) => {
      setError("");
      try {
        const response = await notify.promise(
          API.post("/auth/login", values),
          {
            loading: "Signing in...",
            success: "You are signed in.",
            error: (requestError) => requestError.response?.data?.message || "Unable to sign in. Check your email and password.",
          },
          { errorTitle: "Unable to sign in" },
        );
        dispatch(loginSuccess(response.data));
        const loggedUser = response.data.user;
        if (["admin", "teacher", "student", "parent"].includes(loggedUser?.role)) {
          navigate("/dashboard");
        }
      } catch (requestError) {
        const message = requestError.response?.data?.message || "Unable to sign in. Check your email and password.";
        setError(message);
        notify.error(message, "Unable to sign in");
      }
    },
  });

  const fieldError = (name) =>
    formik.touched[name] && formik.errors[name] ? `${name}-error` : undefined;

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to continue to your school dashboard."
      footer={<p className={styles.formFooterText}>Need an account? <Link className={styles.textLink} to="/register">Create one</Link></p>}
    >
      <form className={styles.form} onSubmit={formik.handleSubmit} noValidate>
        {error && <div className={styles.inlineError} role="alert">{error}</div>}

        <div className={styles.field}>
          <label className={styles.label} htmlFor="login-email">Email address <span className={styles.requiredMarker}>*</span></label>
          <div className={styles.inputWrap}>
            <span className={styles.inputIcon} aria-hidden="true"><FaEnvelope /></span>
            <EmailInput
              id="login-email"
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
          <div className={styles.labelRow}>
            <label className={styles.label} htmlFor="login-password">Password <span className={styles.requiredMarker}>*</span></label>
            <Link className={styles.textLink} to="/forgot-password">Forgot password?</Link>
          </div>
          <div className={styles.inputWrap}>
            <span className={styles.inputIcon} aria-hidden="true"><FaLock /></span>
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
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
          {fieldError("password") && <span id="password-error" className={styles.fieldError}>{formik.errors.password}</span>}
        </div>

        <button type="submit" className={styles.primaryButton} disabled={formik.isSubmitting}>
          {formik.isSubmitting ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </AuthLayout>
  );
}
