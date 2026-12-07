import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FaArrowRight,
  FaBell,
  FaBookOpen,
  FaCalendarCheck,
  FaCheckCircle,
  FaClock,
  FaClipboardList,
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
import Can from "../components/Can";
import UpcomingExamsCard from "../components/UpcomingExamsCard";
import TodayScheduleCard from "../components/TodayScheduleCard";
import UpcomingEventsCard from "../components/UpcomingEventsCard";

const dateLabel = (date) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

export default function TeacherDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    API.get("/dashboard/teacher")
      .then((response) => {
        if (active) setData(response.data.data);
      })
      .catch((error) => {
        if (active) {
          notify.error(error.response?.data?.message || "Failed to load your dashboard");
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
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title="Dashboard" subtitle="Your teaching and attendance overview." breadcrumbs={["School Management", "Dashboard"]} />
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-24 w-full" />)}
        </div>
        <Skeleton className="h-64 w-full" />
      </section>
    );
  }

  if (!data) {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title="Dashboard" subtitle="Your teaching and attendance overview." breadcrumbs={["School Management", "Dashboard"]} />
        <Card>
          <EmptyState
            title="Dashboard unavailable"
            description="Please refresh the page or contact your school administrator."
          />
        </Card>
      </section>
    );
  }

  const summary = data.summary;
  const classes = data.classes || [];
  const assignments = data.assignments || [];
  const classworkDue = data.classworkDue || [];
  const recentAttendance = data.recentAttendance || [];
  const notifications = data.notifications || [];
  const cards = [
    { label: "My classes", value: summary.classes, icon: <FaBookOpen />, tone: "bg-[var(--color-accent-soft)] text-[var(--color-primary)]" },
    { label: "Active students", value: summary.students, icon: <FaUsers />, tone: "bg-[var(--color-accent-soft)] text-[var(--color-primary)]" },
    { label: "Teaching assignments", value: summary.assignments, note: "Subjects you teach in your classes", icon: <FaClipboardList />, tone: "bg-[var(--color-accent-soft)] text-[var(--color-primary)]" },
    { label: "Attendance to complete", value: summary.attendancePending, icon: <FaCalendarCheck />, tone: "bg-[var(--color-accent-soft)] text-[var(--color-primary)]" },
  ];

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Dashboard"
        subtitle={`${data.academicYear?.name ? `${data.academicYear.name} · ` : ""}${dateLabel(data.today)} · Teaching overview`}
        breadcrumbs={["School Management", "Dashboard"]}
        actions={<div className="flex flex-wrap gap-2">
          <Can module="attendance" action="edit"><Link to="/attendance"><Button><FaCalendarCheck /> Take attendance</Button></Link></Can>
          <Can module="assignments" action="view"><Link to="/assignments"><Button variant="outline"><FaBookOpen /> Assignments</Button></Link></Can>
        </div>}
      />
      <Card className="px-5 py-4 sm:px-6">
        <p className="premium-heading text-section-title font-semibold text-[var(--color-text)]">
          Welcome, {data.teacher?.name || "Teacher"}
        </p>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <Card key={card.label} className="p-5">
            <div className="flex items-center gap-4">
              <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg ${card.tone}`}>{card.icon}</span>
              <div>
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{card.label}</p>
                <p className="premium-heading mt-1 text-stat-number font-semibold text-slate-950 dark:text-white">{card.value}</p>
                {card.note && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{card.note}</p>}
              </div>
            </div>
          </Card>
        ))}
      </div>

      <UpcomingExamsCard />
      <UpcomingEventsCard />
      <TodayScheduleCard />

      <Card className="overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6">
          <div><h2 className="font-bold text-slate-950 dark:text-white">My classes</h2><p className="mt-1 text-sm text-slate-500">Teaching allocations and class-teacher responsibilities</p></div>
          <Can module="attendance" action="edit"><Link to="/attendance" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary-700 dark:text-primary-300">Open attendance <FaArrowRight className="text-xs" /></Link></Can>
        </header>
        {classes.length === 0 ? (
          <EmptyState
            icon={<FaBookOpen />}
            title="No classes linked"
            description="Ask your administrator to assign a class or teaching subject."
            action={<Can module="assignments" action="view"><Link to="/assignments"><Button>View assignments</Button></Link></Can>}
          />
        ) : (
          <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6 xl:grid-cols-3">
            {classes.map((schoolClass) => (
              <article key={schoolClass._id} className="rounded-xl border border-slate-200 p-5 transition hover:border-primary-200 hover:shadow-card dark:border-slate-800 dark:hover:border-primary-900">
                <div className="flex items-start justify-between gap-3">
                  <div><p className="text-xs font-bold uppercase tracking-wide text-primary-600 dark:text-primary-300">Class</p><h3 className="mt-1 text-lg font-bold text-slate-950 dark:text-white">{schoolClass.className} <span className="ml-1 text-sm font-medium text-slate-500">Section {schoolClass.section}</span></h3></div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300"><FaUsers /></span>
                </div>
                <div className="mt-5 flex items-end justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div><p className="text-xl font-bold text-slate-950 dark:text-white">{schoolClass.studentCount}</p><p className="text-xs text-slate-500">Active students</p></div>
                  <div className="flex flex-col items-end gap-2">
                    {schoolClass.isClassTeacher && <Badge variant="secondary">Class teacher</Badge>}
                    <Badge variant={schoolClass.attendanceMarked ? "success" : "warning"}>
                      {schoolClass.attendanceMarked ? <FaCheckCircle /> : <FaClock />}
                      {schoolClass.attendanceMarked ? "Marked" : "Pending today"}
                    </Badge>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6">
            <div><h2 className="font-bold text-slate-950 dark:text-white">Recent attendance</h2><p className="mt-1 text-sm text-slate-500">Latest registers recorded</p></div>
            <Can module="attendance_reports" action="view"><Link to="/attendance-history" className="text-sm font-semibold text-primary-700 dark:text-primary-300">View reports</Link></Can>
          </header>
          {recentAttendance.length === 0 ? <EmptyState title="No attendance recorded" /> : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentAttendance.map((attendance) => (
                <article key={attendance._id} className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
                  <div><h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{attendance.className}</h3><p className="mt-1 text-xs text-slate-500">{attendance.subject} · {dateLabel(attendance.date)}</p></div>
                  <div className="flex gap-2"><Badge variant="success">{attendance.present} present</Badge><Badge variant="danger">{attendance.absent} absent</Badge></div>
                </article>
              ))}
            </div>
          )}
        </Card>

        <Card className="overflow-hidden">
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6">
            <div><h2 className="font-bold text-slate-950 dark:text-white">Teaching assignments</h2><p className="mt-1 text-sm text-slate-500">Assigned subjects and classes</p></div>
            <Can module="assignments" action="view"><Link to="/assignments" className="text-sm font-semibold text-primary-700 dark:text-primary-300">View all</Link></Can>
          </header>
          {assignments.length === 0 ? <EmptyState title="No assignments" /> : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {assignments.slice(0, 5).map((assignment) => (
                <article key={assignment._id} className="px-5 py-4 sm:px-6">
                  <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{assignment.subject}</h3><Badge variant="primary">{assignment.className}</Badge></div>
                  <p className="mt-1 text-xs text-slate-400">Assigned {new Date(assignment.createdAt).toLocaleDateString()}</p>
                </article>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6">
          <div><h2 className="font-bold text-slate-950 dark:text-white">Classwork due</h2><p className="mt-1 text-sm text-slate-500">Upcoming in the next 7 days and overdue</p></div>
          <Can module="assignments" action="view"><Link to="/assignments" className="text-sm font-semibold text-primary-700 dark:text-primary-300">View all</Link></Can>
        </header>
        {classworkDue.length === 0 ? <EmptyState title="No classwork due" /> : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {classworkDue.map((item) => (
              <Link
                key={item._id}
                to="/assignments"
                className="flex items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-slate-900 sm:px-6"
              >
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-slate-800 dark:text-slate-200">{item.title}</h3>
                  <p className="mt-1 text-xs text-slate-500">{item.className} · {item.subject} · Due {new Date(item.dueDate).toLocaleDateString()}</p>
                </div>
                <Badge variant={item.status === "overdue" ? "danger" : "warning"}>{item.status === "overdue" ? "Overdue" : "Due soon"}</Badge>
              </Link>
            ))}
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6">
          <div><h2 className="font-bold text-slate-950 dark:text-white">School notifications</h2><p className="mt-1 text-sm text-slate-500">Recent updates</p></div>
          <Can module="notifications" action="view"><Link to="/notification-inbox" className="text-sm font-semibold text-primary-700 dark:text-primary-300">Open inbox</Link></Can>
        </header>
        {notifications.length === 0 ? <EmptyState title="No recent notifications" /> : (
          <div className="grid md:grid-cols-2">
            {notifications.map((notification) => (
              <article key={notification._id} className="border-b border-slate-100 px-5 py-4 dark:border-slate-800 md:[&:nth-last-child(2)]:border-b-0 md:odd:border-r sm:px-6">
                <div className="flex items-start justify-between gap-3"><h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{notification.title}</h3>{!notification.read && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary-500" />}</div>
                <p className="mt-1 line-clamp-2 text-sm text-slate-500">{notification.message}</p>
                <p className="mt-2 text-xs text-slate-400">{new Date(notification.createdAt).toLocaleString()}</p>
              </article>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}
