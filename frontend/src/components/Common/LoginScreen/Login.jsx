import { useEffect, useRef, useState } from "react";
import { useFormik } from "formik";
import * as Yup from "yup";
import { FaArrowLeft, FaEnvelope, FaLock } from "react-icons/fa";
import { FiEye, FiEyeOff } from "react-icons/fi";
import { useDispatch } from "react-redux";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import API from "../../../services/api.js";
import { loginSuccess } from "../../../features/auth/authSlice.js";
import { notify } from "../../../utils/toast.jsx";
import IconButton from "../../UI/IconButton.jsx";
import { EmailInput, EMAIL_PATTERN } from "../../UI/ValidatedInputs.jsx";
import AuthLayout from "../../AuthLayout.jsx";
import ForgotPassword from "./ForgotPassword.jsx";
import styles from "../../AuthLayout.module.css";

export default function Login({ platform = false }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { token, user } = useSelector((state) => state.auth);
  const rememberKey = platform ? "platformRememberEmail" : "rememberEmail";
  const rememberedEmail = localStorage.getItem(rememberKey) || "";
  const [remember, setRemember] = useState(Boolean(rememberedEmail));
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const emailRef = useRef(null);

  const formik = useFormik({
    initialValues: { email: rememberedEmail, password: "" },
    validationSchema: Yup.object({
      email: Yup.string().matches(EMAIL_PATTERN, "Enter a valid email address").required("Email is required"),
      password: Yup.string().required("Password is required"),
    }),
    onSubmit: async (values) => {
      setError("");
      try {
        const res = await notify.promise(
          API.post(platform ? "/platform/auth/login" : "/auth/login", values),
          {
            loading: "Signing in...",
            success: "You are signed in.",
            error: (requestError) => requestError.response?.data?.message || "Unable to sign in. Check your email and password.",
          },
          { errorTitle: "Sign in failed" },
        );
        dispatch(loginSuccess(res.data));

        const loggedUser = res.data.user;
        if (loggedUser.userType === "platform") {
          navigate(loggedUser.mustChangePassword ? "/platform/change-password" : "/platform/dashboard");
        } else if (["admin", "teacher", "student", "parent"].includes(loggedUser.role)) {
          navigate(
            !loggedUser.branchId && (loggedUser.branches || []).length > 1
              ? "/choose-branch"
              : loggedUser.mustChangePassword
                ? "/change-password"
                : "/dashboard",
          );
        }
      } catch (err) {
        const message = err.response?.data?.message || "Unable to sign in. Check your email and password.";
        setError(message);
      }
    },
  });

  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  const handleRememberChange = (event) => {
    const checked = event.target.checked;
    setRemember(checked);
    if (checked) {
      localStorage.setItem(rememberKey, formik.values.email);
    } else {
      localStorage.removeItem(rememberKey);
    }
  };

  const handleEmailChange = (event) => {
    formik.handleChange(event);
    if (error) setError("");
    if (remember) localStorage.setItem(rememberKey, event.target.value);
  };

  if (token && user?.userType === "platform") {
    return <Navigate to={user.mustChangePassword ? "/platform/change-password" : "/platform/dashboard"} replace />;
  }
  if (platform && token && user?.userType === "tenant") {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <AuthLayout
      title={showForgotPassword ? "" : platform ? "Platform Admin" : "Welcome back"}
      subtitle={showForgotPassword ? "" : platform ? "Sign in to manage the school platform." : "Sign in to continue to your school workspace."}
      footer={
        showForgotPassword ? (
          <button
            type="button"
            className={styles.textButton}
            onClick={() => setShowForgotPassword(false)}
          >
            <FaArrowLeft aria-hidden="true" /> Back to sign in
          </button>
        ) : platform ? (
          <p className={styles.formFooterText}>Platform administrator access only.</p>
        ) : (
          <>
            <p className={styles.formFooterText}>
              New to the school portal?{" "}
              <Link className={styles.textLink} to="/register">Create an account</Link>
            </p>
            <p className={styles.formFooterText}>
              <Link className={styles.textLink} to="/platform/login">Platform administrator sign in</Link>
            </p>
          </>
        )
      }
    >
      {showForgotPassword ? (
        <ForgotPassword />
      ) : (
        <form className={styles.form} onSubmit={formik.handleSubmit} noValidate>
          {error && (
            <div className={styles.inlineError} role="alert">
              {error}
            </div>
          )}

          <div className={styles.field}>
            <label className={styles.label} htmlFor="login-email">Email address</label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon} aria-hidden="true"><FaEnvelope /></span>
              <EmailInput
                ref={emailRef}
                id="login-email"
                name="email"
                autoComplete="email"
                placeholder={platform ? "admin@platform.com" : "you@school.edu"}
                className={styles.input}
                value={formik.values.email}
                error={formik.touched.email ? formik.errors.email : undefined}
                onBlur={formik.handleBlur}
                aria-invalid={Boolean(formik.touched.email && formik.errors.email)}
                aria-describedby={formik.touched.email && formik.errors.email ? "login-email-error" : undefined}
                onChange={handleEmailChange}
              />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="login-password">Password</label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon} aria-hidden="true"><FaLock /></span>
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                className={`${styles.input} ${styles.inputWithAction}`}
                aria-invalid={Boolean(formik.touched.password && formik.errors.password)}
                aria-describedby={formik.touched.password && formik.errors.password ? "login-password-error" : undefined}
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
            {formik.touched.password && formik.errors.password && (
              <span id="login-password-error" className={styles.fieldError}>{formik.errors.password}</span>
            )}
          </div>

          <div className={styles.formOptions}>
            <label className={styles.rememberLabel}>
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={remember}
                onChange={handleRememberChange}
              />
              Remember me
            </label>
            {!platform && (
              <button
                type="button"
                className={styles.textButton}
                onClick={() => setShowForgotPassword(true)}
              >
                Forgot password?
              </button>
            )}
          </div>

          <button type="submit" className={styles.primaryButton} disabled={formik.isSubmitting}>
            {formik.isSubmitting ? "Signing in..." : "Sign in"}
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
