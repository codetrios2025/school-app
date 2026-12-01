import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FaBell, FaCalendarCheck, FaMoneyBillWave, FaUserGraduate } from "react-icons/fa";
import API from "../services/api";
import { notification } from "../components/UI/notification";
import Card from "../components/ui/Card";
import Badge from "../components/ui/Badge";
import Select from "../components/ui/Select";
import EmptyState from "../components/ui/EmptyState";
import { Skeleton } from "../components/ui/Skeleton";
import PageHeader from "../components/UI/PageHeader";

const money = (amount, currency = "INR") =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amount || 0);

export default function ParentDashboard() {
  const [data, setData] = useState(null);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    API.get("/parent/dashboard")
      .then((response) => {
        if (!active) return;
        const dashboard = response.data.data;
        setData(dashboard);
        setSelectedId(dashboard.students?.[0]?._id || "");
      })
      .catch((error) => {
        if (active) {
          notification.error(error.response?.data?.message || "Failed to load family dashboard");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title="Family dashboard" subtitle="Attendance, fee balances, and school updates." breadcrumbs={["School Management", "Dashboard"]} />
        <Skeleton className="h-28 w-full" />
        <div className="grid gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((item) => <Skeleton key={item} className="h-24 w-full" />)}
        </div>
        <Skeleton className="h-64 w-full" />
      </section>
    );
  }

  if (!data?.students?.length) {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title="Family dashboard" subtitle="Attendance, fee balances, and school updates." breadcrumbs={["School Management", "Dashboard"]} />
        <Card>
          <EmptyState
            icon={<FaUserGraduate />}
            title="No student profiles linked"
            description="Ask the school administrator to add your email address to your student's parent contact details."
          />
        </Card>
      </section>
    );
  }

  const child = data.students.find((student) => student._id === selectedId) || data.students[0];
  const outstanding = child.fees.filter((fee) => fee.balance > 0);

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={data.students.length > 1 ? "Family dashboard" : `${child.name}'s dashboard`}
        subtitle="Attendance, fee balances, and school updates."
        breadcrumbs={["School Management", "Dashboard"]}
        actions={data.students.length > 1 && (
          <Select
            label="Student"
            value={selectedId}
            onChange={(event) => setSelectedId(event.target.value)}
            className="w-full sm:w-64"
          >
            {data.students.map((student) => (
              <option key={student._id} value={student._id}>
                {student.name} · {student.className} {student.section}
              </option>
            ))}
          </Select>
        )}
      />

      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary-50 text-2xl text-primary-600 dark:bg-primary-950 dark:text-primary-300"><FaUserGraduate /></span>
          <div>
            <h2 className="text-lg font-bold text-slate-950 dark:text-white">{child.name}</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {child.className ? `Class ${child.className} · Section ${child.section}` : "Class not assigned"}
              {child.admissionNo ? ` · Admission ${child.admissionNo}` : ""}
            </p>
          </div>
        </div>
        <Badge variant={child.status === "inactive" ? "neutral" : "success"}>{child.status || "active"}</Badge>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Attendance", value: `${child.attendance.percentage}%`, note: `${child.attendance.present} of ${child.attendance.total} sessions present`, icon: <FaCalendarCheck />, tone: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300" },
          { label: "Outstanding fees", value: money(child.feeBalance), note: `${child.overdueFees} overdue fee${child.overdueFees === 1 ? "" : "s"}`, icon: <FaMoneyBillWave />, tone: "bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-300" },
          { label: "School updates", value: data.notifications.length, note: "Recent announcements", icon: <FaBell />, tone: "bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300" },
        ].map((stat) => (
          <Card key={stat.label} className="flex items-center gap-4 p-5">
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${stat.tone}`}>{stat.icon}</span>
            <div><p className="text-sm text-slate-500">{stat.label}</p><p className="text-xl font-bold text-slate-950 dark:text-white">{stat.value}</p><p className="text-xs text-slate-400">{stat.note}</p></div>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <div><h2 className="font-bold text-slate-950 dark:text-white">Recent attendance</h2><p className="mt-0.5 text-sm text-slate-500">{child.name}</p></div>
            <Link to="/my-attendance" className="text-sm font-semibold text-primary-700 dark:text-primary-300">Full history</Link>
          </header>
          {child.attendance.recent.length === 0 ? (
            <EmptyState title="No attendance records" description="Records will appear when entered by the teacher." />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {child.attendance.recent.map((record) => (
                <div key={record._id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                  <div><p className="text-sm font-medium text-slate-800 dark:text-slate-200">{record.subject}</p><p className="mt-0.5 text-xs text-slate-500">{new Date(`${record.date}T00:00:00`).toLocaleDateString()}</p></div>
                  <Badge variant={record.status === "present" ? "success" : "danger"}>{record.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="overflow-hidden">
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <div><h2 className="font-bold text-slate-950 dark:text-white">Fee details</h2><p className="mt-0.5 text-sm text-slate-500">Charges and recorded payments</p></div>
            <Link to="/fees" className="text-sm font-semibold text-primary-700 dark:text-primary-300">View fees</Link>
          </header>
          {child.fees.length === 0 ? (
            <EmptyState title="No fee records" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {child.fees.slice(0, 6).map((fee) => (
                <article key={fee._id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                  <div>
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{fee.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">Due {new Date(fee.dueDate).toLocaleDateString()} {fee.academicYear ? `· ${fee.academicYear}` : ""}</p>
                  </div>
                  <div className="text-right"><p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{money(fee.balance, fee.currency)} due</p><Badge variant={fee.status === "overdue" ? "danger" : fee.status === "paid" ? "success" : "warning"}>{fee.status}</Badge></div>
                </article>
              ))}
            </div>
          )}
          {outstanding.length > 0 && (
            <div className="border-t border-slate-100 px-5 py-3 dark:border-slate-800">
              <Link to="/fees" className="text-sm font-semibold text-primary-700 dark:text-primary-300">Open fee management</Link>
            </div>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div><h2 className="font-bold text-slate-950 dark:text-white">School announcements</h2><p className="mt-0.5 text-sm text-slate-500">Updates for {child.name} and their class</p></div>
          <FaBell className="text-primary-500" />
        </header>
        {data.notifications.length === 0 ? <EmptyState title="No recent school updates" /> : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.notifications.map((notification) => (
              <article key={notification._id} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{notification.title}</h3><time className="text-xs text-slate-400">{new Date(notification.createdAt).toLocaleString()}</time></div>
                <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">{notification.message}</p>
              </article>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}
