import { useEffect, useState } from "react";
import { FiBookOpen, FiBriefcase, FiCreditCard, FiUsers } from "react-icons/fi";
import API from "../../services/api";
import PageHeader from "../../components/UI/PageHeader";
import StatCard from "../../components/UI/StatCard";
import { notify } from "../../utils/toast.jsx";

export default function PlatformDashboard() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    API.get("/platform/dashboard")
      .then((response) => {
        if (active) setStats(response.data.data);
      })
      .catch((requestError) => {
        if (!active) return;
        const message = requestError.response?.data?.message || "Unable to load platform metrics";
        setError(message);
        notify.error(message);
      });
    return () => { active = false; };
  }, []);

  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Platform Dashboard"
        subtitle="Overview of organizations, subscriptions, usage, and support."
        breadcrumbs={[{ label: "Platform", to: "/platform/dashboard" }, "Platform Dashboard"]}
      />
      {error && (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-card border border-danger/30 bg-danger/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-danger">{error}</p>
          <button type="button" onClick={() => window.location.reload()} className="min-h-10 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-card)] px-4 text-sm font-semibold text-[var(--color-text)]">Retry</button>
        </div>
      )}
      <section aria-label="Platform metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Organizations" value={stats?.organizations ?? "—"} icon={<FiBriefcase />} loading={!stats && !error} />
        <StatCard label="Branches" value={stats?.branches ?? "—"} icon={<FiBookOpen />} loading={!stats && !error} />
        <StatCard label="Monthly recurring revenue" value={stats ? `₹${Number(stats.mrr).toLocaleString("en-IN")}` : "—"} icon={<FiCreditCard />} loading={!stats && !error} />
        <StatCard label="Students" value={stats?.totalStudents ?? "—"} icon={<FiUsers />} loading={!stats && !error} />
        <StatCard label="Active subscriptions" value={stats?.subscriptions?.active ?? "—"} detail={`${stats?.subscriptions?.trial ?? 0} trial`} loading={!stats && !error} />
        <StatCard label="Teachers" value={stats?.totalTeachers ?? "—"} loading={!stats && !error} />
        <StatCard label="Overdue invoices" value={stats?.overdueInvoices ?? "—"} loading={!stats && !error} />
        <StatCard label="Open support tickets" value={stats?.openTickets ?? "—"} loading={!stats && !error} />
      </section>
      <section className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-card">
        <h2 className="font-semibold">Subscription status</h2>
        {stats ? (
          <div className="mt-4 flex flex-wrap gap-3 text-sm">
            {Object.entries(stats.subscriptions || {}).map(([status, count]) => (
              <div key={status} className="rounded-lg bg-[var(--color-app-bg)] px-4 py-3">
                <span className="capitalize text-muted">{status.replace(/([A-Z])/g, " $1")}</span>
                <strong className="ml-3">{count}</strong>
              </div>
            ))}
          </div>
        ) : <p className="mt-3 text-sm text-muted">{error ? "Metrics unavailable" : "Loading metrics…"}</p>}
      </section>
      {stats && (
        <section className="grid gap-4 xl:grid-cols-2">
          {[
            ["Organization growth", stats.monthlyGrowth || [], "count"],
            ["Paid revenue", stats.monthlyRevenue || [], "amount"],
          ].map(([title, series, key]) => {
            const maximum = Math.max(1, ...series.map((item) => item[key] || 0));
            return (
              <article key={title} className="min-w-0 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-card">
                <h2 className="font-semibold">{title}</h2>
                <div className="mt-5 flex h-40 items-end gap-2 overflow-x-auto border-b border-[var(--color-border)] pb-2">
                  {series.length ? series.map((item) => (
                    <div key={`${item._id.year}-${item._id.month}`} className="flex h-full min-w-8 flex-1 flex-col items-center justify-end gap-2">
                      <span className="text-[10px] text-muted">{key === "amount" ? `₹${Math.round(item[key])}` : item[key]}</span>
                      <div
                        aria-label={`${item._id.month}/${item._id.year}: ${item[key]}`}
                        className={`w-full max-w-10 rounded-t ${key === "amount" ? "bg-[var(--color-accent)]" : "bg-[var(--color-primary)]"}`}
                        style={{ height: `${Math.max(4, (item[key] / maximum) * 100)}%` }}
                      />
                      <span className="text-[10px] text-muted">{String(item._id.month).padStart(2, "0")}/{String(item._id.year).slice(-2)}</span>
                    </div>
                  )) : <p className="pb-3 text-sm text-muted">No monthly data yet.</p>}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </section>
  );
}
