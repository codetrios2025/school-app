import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import {
  FaArrowRight,
  FaBell,
  FaCalendarCheck,
  FaChalkboard,
  FaClipboardList,
  FaMoneyBillWave,
  FaUserGraduate,
  FaUsers,
} from "react-icons/fa";
import API from "../services/api";
import { notify } from "../utils/toast.jsx";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Badge from "../components/ui/Badge";
import EmptyState from "../components/ui/EmptyState";
import { Skeleton } from "../components/ui/Skeleton";
import PageHeader from "../components/UI/PageHeader";
import StatCard from "../components/UI/StatCard";
import Can from "../components/Can";
import UpcomingExamsCard from "../components/UpcomingExamsCard";
import UpcomingCalendarEventsCard from "../components/UpcomingEventsCard";
import { usePermission } from "../features/auth/permissions";

const dateLabel = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
}).format(new Date());

const formatMoney = (amount, currency) => {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(amount || 0);
  } catch {
    return `${currency} ${(amount || 0).toLocaleString()}`;
  }
};

function StaffHRSummaryCards() {
  const canViewAttendance = usePermission("staff_attendance", "view");
  const canViewLeave = usePermission("leave", "view");
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!canViewAttendance || !canViewLeave) {
      return undefined;
    }
    let active = true;
    API.get("/staff-hr/summary")
      .then((response) => { if (active) setSummary(response.data.data); })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Unable to load staff HR summary");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canViewAttendance, canViewLeave]);

  if (!canViewAttendance || !canViewLeave) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <StatCard label="Staff present today" value={summary?.presentToday ?? 0} loading={loading} icon={<FaUsers />} />
      <StatCard label="On leave today" value={summary?.onLeaveToday ?? 0} loading={loading} icon={<FaCalendarCheck />} />
      <StatCard label="Pending leave requests" value={summary?.pendingLeaveRequests ?? 0} loading={loading} icon={<FaClipboardList />} />
    </div>
  );
}

function PayrollSummaryCard() {
  const canViewPayroll = usePermission("payroll", "view");
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!canViewPayroll) return undefined;
    let active = true;
    API.get("/payroll/summary")
      .then((response) => { if (active) setSummary(response.data.data); })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Unable to load payroll summary");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canViewPayroll]);

  if (!canViewPayroll) return null;
  return (
    <Link to="/payroll" className="block rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]">
      <StatCard
        label={`Payroll for ${summary?.month || "this month"}`}
        value={summary?.status || "Loading"}
        detail="Open payroll"
        icon={<FaMoneyBillWave />}
        loading={loading}
      />
    </Link>
  );
}

function LibrarySummaryCards() {
  const canViewLibrary = usePermission("library", "view");
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!canViewLibrary) return undefined;
    let active = true;
    API.get("/library/summary")
      .then((response) => { if (active) setSummary(response.data.data); })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Unable to load Library summary");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canViewLibrary]);

  if (!canViewLibrary) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Link to="/library"><StatCard label="Books issued today" value={summary?.issuedToday ?? 0} loading={loading} /></Link>
      <Link to="/library?tab=circulation"><StatCard label="Due today" value={summary?.dueToday ?? 0} loading={loading} /></Link>
      <Link to="/library?tab=circulation"><StatCard label="Overdue books" value={summary?.overdue ?? 0} loading={loading} /></Link>
      <Link to="/library?tab=fines"><StatCard label="Fines collected this month" value={`₹${((summary?.finesCollectedThisMonthPaise || 0) / 100).toLocaleString("en-IN")}`} loading={loading} /></Link>
    </div>
  );
}

function TransportSummaryCards() {
  const canViewTransport = usePermission("transport", "view");
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!canViewTransport) return undefined;
    let active = true;
    API.get("/transport/summary")
      .then((response) => { if (active) setSummary(response.data.data); })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Unable to load Transport summary");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canViewTransport]);

  if (!canViewTransport) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <Link to="/transport"><StatCard label="Active vehicles" value={summary?.activeVehicles ?? 0} loading={loading} /></Link>
      <Link to="/transport?tab=routes"><StatCard label="Transport routes" value={summary?.routes ?? 0} loading={loading} /></Link>
      <Link to="/transport?tab=assignments"><StatCard label="Members using transport" value={summary?.membersUsingTransport ?? 0} loading={loading} /></Link>
      <Link to="/transport?tab=vehicles"><StatCard label="Seats available" value={summary?.seatsAvailable ?? 0} loading={loading} /></Link>
      <Link to="/transport?tab=overview"><StatCard label="Documents expiring soon" value={summary?.documentsExpiringSoon ?? 0} loading={loading} /></Link>
    </div>
  );
}

export default function AdminDashboard() {
  const user = useSelector((state) => state.auth.user);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    API.get("/dashboard/admin")
      .then((response) => {
        if (active) {
          setData(response.data.data);
          setError("");
        }
      })
      .catch((requestError) => {
        if (!active) return;
        const message =
          requestError.response?.data?.message ||
          "Unable to load the school dashboard. Please try again.";
        setError(message);
        notify.error(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [retryKey]);

  const retry = () => {
    setLoading(true);
    setError("");
    setRetryKey((current) => current + 1);
  };

  const summary = data?.summary;
  const stats = [
    { label: "Active students", value: summary?.students, note: "Enrolled students", icon: <FaUserGraduate /> },
    { label: "Active teachers", value: summary?.teachers, note: "Teaching staff", icon: <FaUsers /> },
    { label: "Classes", value: summary?.classes, note: "Classes and sections", icon: <FaChalkboard /> },
    { label: "Attendance sessions", value: summary?.attendanceSessionsToday, note: "Recorded today", icon: <FaCalendarCheck /> },
  ];

  const present = summary?.presentToday || 0;
  const absent = summary?.absentToday || 0;
  const attendanceTotal = present + absent;
  const presentPercentage = attendanceTotal ? Math.round((present / attendanceTotal) * 100) : 0;
  const absentPercentage = attendanceTotal ? Math.round((absent / attendanceTotal) * 100) : 0;

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Dashboard"
        subtitle={`Welcome, ${user?.name || "Administrator"} · ${data?.academicYear?.name ? `${data.academicYear.name} · ` : ""}${data?.schoolName ? `${data.schoolName} · ` : ""}${dateLabel}`}
        breadcrumbs={["School Management", "Dashboard"]}
        actions={<div className="flex flex-wrap gap-2">
          <Can module="attendance_reports" action="view"><Link to="/attendance-history"><Button variant="outline"><FaClipboardList /> Reports</Button></Link></Can>
          <Can module="notifications" action="create"><Link to="/notification"><Button><FaBell /> Send announcement</Button></Link></Can>
        </div>}
      />

      {error && !data ? (
        <Card className="p-4 sm:p-6">
          <EmptyState
            title="Dashboard data is unavailable"
            description={error}
            action={<Button onClick={retry}>Try again</Button>}
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map((stat) => (
              <StatCard
                key={stat.label}
                label={stat.label}
                value={(stat.value ?? 0).toLocaleString()}
                detail={stat.note}
                icon={stat.icon}
                loading={loading}
              />
            ))}
          </div>

          <StaffHRSummaryCards />
          <PayrollSummaryCard />
          <LibrarySummaryCards />
          <TransportSummaryCards />
          <UpcomingExamsCard />
          <UpcomingCalendarEventsCard />

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_1fr]">
            <Card className="overflow-hidden">
              <header className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-4 sm:px-6">
                <div>
                  <h2 className="text-section-title font-semibold text-[var(--color-text)]">Attendance overview</h2>
                  <p className="mt-2 text-sm text-muted">Student attendance recorded today</p>
                </div>
                <Can module="attendance_reports" action="view"><Link to="/attendance-history" className="text-sm font-semibold text-primary-700">View reports</Link></Can>
              </header>
              <div className="p-4 sm:p-6">
                {loading ? <Skeleton className="h-32 w-full" /> : (
                  <>
                    <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
                      <div className="rounded-xl bg-[var(--color-app-bg)] p-4 sm:p-6">
                        <p className="text-sm text-muted">Present today</p>
                        <p className="premium-heading mt-2 text-stat-number font-semibold tabular-nums text-[var(--color-text)]">{present}</p>
                        <progress className="premium-progress mt-4" max="100" value={presentPercentage} aria-label="Present attendance percentage" />
                        <div className="mt-2 flex justify-between text-xs text-muted">
                          <span>{presentPercentage}% present</span>
                          <span>{absentPercentage}% absent</span>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-1">
                        <div className="rounded-xl border border-success/20 bg-success/10 p-4">
                          <p className="text-xs font-semibold text-success">Present</p>
                          <p className="mt-2 text-xl font-bold tabular-nums text-success">{present}</p>
                        </div>
                        <div className="rounded-xl border border-danger/20 bg-danger/10 p-4">
                          <p className="text-xs font-semibold text-danger">Absent</p>
                          <p className="mt-2 text-xl font-bold tabular-nums text-danger">{absent}</p>
                        </div>
                      </div>
                    </div>
                    <div className="mt-6 border-t border-[var(--color-border)] pt-6">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-section-title font-semibold text-[var(--color-text)]">Recent attendance</h3>
                        <span className="text-xs text-muted">Latest registers</span>
                      </div>
                      {data?.recentAttendance?.length ? (
                        <div className="divide-y divide-[var(--color-border)]">
                          {data.recentAttendance.map((record) => (
                            <div key={record._id} className="flex items-center justify-between gap-3 py-3 first:pt-0">
                              <div>
                                <p className="text-sm font-semibold text-[var(--color-text)]">{record.className}</p>
                                <p className="mt-2 text-xs text-muted">{record.subject} · {new Date(`${record.date}T00:00:00`).toLocaleDateString()}</p>
                              </div>
                              <div className="flex gap-2">
                                <Badge variant="success">{record.present} present</Badge>
                                <Badge variant="danger">{record.absent} absent</Badge>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : <EmptyState title="No recent attendance" description="No class registers have been submitted today." />}
                    </div>
                  </>
                )}
              </div>
            </Card>

            <Card className="overflow-hidden">
              <header className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-4 sm:px-6">
                <div>
                  <h2 className="text-section-title font-semibold text-[var(--color-text)]">Fee summary</h2>
                  <p className="mt-2 text-sm text-muted">Collection and outstanding balances</p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-success/10 text-success"><FaMoneyBillWave /></span>
              </header>
              {loading ? (
                <div className="space-y-3 p-4 sm:p-6"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>
              ) : data?.feeTotals?.length ? (
                <div className="p-4 sm:p-6">
                  {data.feeTotals.map((fee) => {
                    const billed = fee.billed || 0;
                    const collected = fee.collected || 0;
                    const percentage = billed ? Math.min(100, Math.round((collected / billed) * 100)) : 0;
                    return (
                      <div key={fee.currency} className="mb-4 last:mb-0">
                        <div className="flex items-end justify-between gap-3">
                          <div>
                            <p className="text-xs font-semibold uppercase text-muted">{fee.currency}</p>
                            <p className="mt-2 text-lg font-bold tabular-nums text-[var(--color-text)]">{formatMoney(collected, fee.currency)}</p>
                            {fee.concessions > 0 && <p className="mt-1 text-xs text-muted">{formatMoney(fee.grossBilled, fee.currency)} gross billed · {formatMoney(fee.concessions, fee.currency)} discounts</p>}
                          </div>
                          <p className="text-xs font-semibold tabular-nums text-right text-warning">{formatMoney(fee.outstanding, fee.currency)} due</p>
                        </div>
                        <progress className="premium-progress mt-3 premium-progress--success" max="100" value={percentage} aria-label={`${fee.currency} fees collected`} />
                        <p className="mt-2 text-xs text-muted">{percentage}% collected</p>
                      </div>
                    );
                  })}
                </div>
              ) : <EmptyState title="No fee records" description="Fee totals will appear after records are created." />}
              <Can module="fees" action="view">
                <Link to="/fees" className="flex items-center justify-between border-t border-[var(--color-border)] px-4 py-4 text-sm font-semibold text-primary-700 sm:px-6">
                  Open fee management <FaArrowRight className="text-xs" />
                </Link>
              </Can>
            </Card>
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_1fr]">
            <Card className="p-4 sm:p-6">
              <div className="mb-4">
              <h2 className="text-section-title font-semibold text-[var(--color-text)]">Quick actions</h2>
              <p className="mt-2 text-sm text-muted">Common school administration tasks</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { label: "Add student", to: "/students/add-student", module: "students", action: "create", icon: <FaUserGraduate />, tone: "bg-[var(--color-accent-soft)] text-[var(--color-primary)]" },
                  { label: "Manage teachers", to: "/teachers", module: "teachers", action: "view", icon: <FaUsers />, tone: "bg-[var(--color-accent-soft)] text-[var(--color-primary)]" },
                  { label: "Manage classes", to: "/classes", module: "classes", action: "view", icon: <FaChalkboard />, tone: "bg-[var(--color-accent-soft)] text-[var(--color-primary)]" },
                  { label: "Fee management", to: "/fees", module: "fees", action: "view", icon: <FaMoneyBillWave />, tone: "bg-[var(--color-accent-soft)] text-[var(--color-primary)]" },
                ].map((action) => (
                  <Can key={action.label} module={action.module} action={action.action}>
                    <Link to={action.to} className="group flex items-center gap-3 rounded-xl border border-[var(--color-border)] p-4 transition hover:border-primary-200 hover:bg-primary-50/30">
                      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${action.tone}`}>{action.icon}</span>
                      <span className="flex-1 text-sm font-semibold text-[var(--color-text)]">{action.label}</span>
                      <FaArrowRight className="text-xs text-muted transition group-hover:text-primary-600" />
                    </Link>
                  </Can>
                ))}
              </div>
            </Card>

            <Card className="overflow-hidden">
              <header className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-4 sm:px-6">
                <div><h2 className="text-section-title font-semibold text-[var(--color-text)]">Recent updates</h2><p className="mt-2 text-sm text-muted">Latest announcements</p></div>
                <Can module="notifications" action="view"><Link to="/notification-history" className="text-sm font-semibold text-primary-700">View all</Link></Can>
              </header>
              {loading ? <div className="space-y-3 p-4 sm:p-6"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div> : data?.notifications?.length ? (
                <div className="divide-y divide-[var(--color-border)]">
                  {data.notifications.map((notification) => (
                    <article key={notification._id} className="flex gap-3 px-4 py-4 sm:px-6">
                      <span className="mt-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-600"><FaBell /></span>
                      <div className="min-w-0"><p className="truncate text-sm font-semibold text-[var(--color-text)]">{notification.title}</p><p className="mt-2 line-clamp-2 text-xs leading-5 text-muted">{notification.message}</p><p className="mt-2 text-muted-copy text-muted">{notification.sender} · {new Date(notification.createdAt).toLocaleDateString()}</p></div>
                    </article>
                  ))}
                </div>
              ) : <EmptyState title="No recent updates" description="No school announcements have been sent yet." />}
            </Card>
          </div>
        </>
      )}
    </section>
  );
}
