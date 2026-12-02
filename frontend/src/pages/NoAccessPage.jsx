import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { FiLock } from "react-icons/fi";
import PageHeader from "../components/UI/PageHeader";
import PrimaryButton from "../components/UI/PrimaryButton";
import { hasPermission } from "../features/auth/permissions";

const availablePages = [
  ["dashboard", "view", "/dashboard", "Go to dashboard"],
  ["fees", "view", "/fees", "Go to fees"],
  ["classes", "view", "/classes", "Go to classes"],
  ["subjects", "view", "/subjects", "Go to subjects"],
  ["students", "view", "/students", "Go to students"],
  ["teachers", "view", "/teachers", "Go to teachers"],
  ["academic_year", "view", "/academic-years", "Go to academic years"],
];

export default function NoAccessPage({ error, onRetry }) {
  const navigate = useNavigate();
  const { permissions } = useSelector((state) => state.auth);
  const fallback = availablePages.find(([module, action]) =>
    hasPermission(permissions, module, action),
  );

  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={error ? "Unable to verify access" : "No access"}
        subtitle={
          error
            ? error
            : "Your account does not have permission to view this page."
        }
        breadcrumbs={["No access"]}
      />
      <div className="mx-auto flex max-w-xl flex-col items-center rounded-card border border-[var(--color-border)] bg-[var(--color-card)] px-6 py-12 text-center shadow-card">
        <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-2xl text-[var(--color-primary)]">
          <FiLock aria-hidden="true" />
        </span>
        <h2 className="premium-heading text-section-title font-semibold text-[var(--color-text)]">
          {error ? "Please try again" : "This page is restricted"}
        </h2>
        <p className="mt-2 text-muted-copy text-muted">
          {error
            ? "We could not confirm your current permissions."
            : "If you need access, contact your school administrator."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {onRetry ? (
            <PrimaryButton onClick={onRetry}>Retry</PrimaryButton>
          ) : fallback ? (
            <PrimaryButton onClick={() => navigate(fallback[2], { replace: true })}>
              {fallback[3]}
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={() => navigate("/", { replace: true })}>
              Return to sign in
            </PrimaryButton>
          )}
        </div>
      </div>
    </section>
  );
}
