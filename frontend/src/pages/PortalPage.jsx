import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import {
  FiBell,
  FiBookOpen,
  FiCalendar,
  FiClock,
  FiDollarSign,
  FiFileText,
  FiUser,
} from "react-icons/fi";
import API from "../services/api";
import { notify } from "../utils/toast.jsx";
import { downloadReportCardsPdf } from "../utils/reportCardPdf";
import Card from "../components/ui/Card";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import EmptyState from "../components/ui/EmptyState";
import PageHeader from "../components/UI/PageHeader";
import FormDialog from "../components/UI/FormDialog";
import SecondaryButton from "../components/UI/SecondaryButton";
import StatCard from "../components/ui/StatCard";
import { Skeleton } from "../components/ui/Skeleton";
import { Table, TableBody, TableCell, TableHead, TableRow } from "../components/ui/Table";
import UpcomingEventsCard from "../components/UpcomingEventsCard";

const pageConfig = {
  dashboard: { endpoint: "dashboard", description: "Your school day at a glance." },
  attendance: { endpoint: "attendance", description: "Review attendance for the selected student." },
  timetable: { endpoint: "timetable", description: "Weekly class schedule." },
  assignments: { endpoint: "assignments", description: "Classwork, due dates, and status." },
  results: { endpoint: "results", description: "Published exam results and report cards." },
  fees: { endpoint: "fees", description: "Read-only invoices and balances." },
  notifications: { endpoint: "notifications", description: "Updates from your school and class." },
  profile: { endpoint: "profile", description: "Your account and student details." },
};

const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};
const displayDate = (value, options = { month: "short", day: "numeric", year: "numeric" }) => {
  if (!value) return "—";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00`)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(undefined, options);
};
const money = (amount, currency = "INR") =>
  new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(amount || 0);

function CommunicationPreferences() {
  const [optedOut, setOptedOut] = useState([]);
  const [available, setAvailable] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    API.get("/communication/preferences")
      .then((response) => {
        if (active) setOptedOut(response.data.data?.optedOutChannels || []);
      })
      .catch((error) => {
        if (!active) return;
        if (error.response?.status === 403) setAvailable(false);
        else notify.error(error);
      });
    return () => { active = false; };
  }, []);

  const toggle = async (channel) => {
    const updated = optedOut.includes(channel)
      ? optedOut.filter((item) => item !== channel)
      : [...optedOut, channel];
    setSaving(true);
    try {
      const response = await API.put("/communication/preferences", { optedOutChannels: updated });
      setOptedOut(response.data.data?.optedOutChannels || updated);
    } catch (error) {
      notify.error(error);
    } finally {
      setSaving(false);
    }
  };

  if (!available) return null;
  return (
    <Card className="p-5">
      <h2 className="font-semibold text-[var(--color-text)]">Message preferences</h2>
      <p className="mt-1 text-sm text-muted">Choose which optional external message channels you receive.</p>
      <div className="mt-3 flex flex-wrap gap-4">
        {["email", "sms", "whatsapp"].map((channel) => (
          <label key={channel} className="flex items-center gap-2 text-sm capitalize">
            <input
              type="checkbox"
              checked={!optedOut.includes(channel)}
              disabled={saving}
              onChange={() => toggle(channel)}
            />
            Receive {channel}
          </label>
        ))}
      </div>
    </Card>
  );
}

function LoadingView({ title, description }) {
  return (
    <section className="space-y-6 p-4 sm:p-6 lg:p-8" aria-busy="true">
      <PageHeader title={title} description={description} breadcrumbs={["Portal", title]} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-28 w-full" />)}
      </div>
      <Skeleton className="h-64 w-full" />
    </section>
  );
}

function AttendanceCalendar({ records, month }) {
  const [year, monthNumber] = month.split("-").map(Number);
  const firstDay = new Date(year, monthNumber - 1, 1).getDay();
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const recordsByDate = new Map(records.map((record) => [record.date, record.status]));
  const cells = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  while (cells.length % 7) cells.push(null);
  const tone = {
    present: "bg-success/10 text-success",
    absent: "bg-danger/10 text-danger",
    late: "bg-warning/15 text-warning",
  };
  return (
    <div>
      <div className="mb-2 grid grid-cols-7 text-center text-xs font-semibold text-muted">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day} className="py-2">{day}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {cells.map((day, index) => {
          if (!day) return <span key={`empty-${index}`} className="min-h-12 rounded-lg sm:min-h-16" />;
          const date = `${month}-${String(day).padStart(2, "0")}`;
          const status = recordsByDate.get(date);
          return (
            <div key={date} className={`flex min-h-12 flex-col items-center justify-center rounded-lg border border-[var(--color-border)] text-sm sm:min-h-16 ${status ? tone[status] || "bg-[var(--color-app-bg)] text-muted" : "text-[var(--color-text)]"}`}>
              <span className="font-semibold">{day}</span>
              {status && <span className="mt-0.5 text-[9px] capitalize sm:text-[10px]">{status}</span>}
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap gap-3 text-xs text-muted">
        {["present", "absent", "late"].map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5 capitalize">
            <span className={`h-2.5 w-2.5 rounded-full ${tone[status]}`} />{status}
          </span>
        ))}
      </div>
    </div>
  );
}

function DashboardView({ data }) {
  const student = data.student || {};
  const stats = [
    { label: "Attendance", value: `${data.attendance?.percentage || 0}%`, detail: `${data.attendance?.present || 0} present days`, icon: <FiCalendar /> },
    { label: "Pending assignments", value: data.pendingAssignments || 0, detail: "Due in your class", icon: <FiFileText /> },
    { label: "Fees due", value: money(data.feeDue), detail: data.feeDueDate ? `Next due ${displayDate(data.feeDueDate)}` : "No pending invoices", icon: <FiDollarSign /> },
    { label: "Next exam", value: data.nextExam?.name || "None scheduled", detail: data.nextExam ? displayDate(data.nextExam.startDate) : "Check back later", icon: <FiBookOpen /> },
  ];
  return (
    <div className="space-y-6">
      <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-[var(--color-text)]">{student.name}</h2>
          <p className="mt-1 text-sm text-muted">
            {[student.className && `Class ${student.className}`, student.section && `Section ${student.section}`, student.rollNumber && `Roll ${student.rollNumber}`].filter(Boolean).join(" · ") || "Class details unavailable"}
          </p>
        </div>
        <Badge variant="success">Active</Badge>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => <StatCard key={stat.label} {...stat} />)}
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <header className="border-b border-[var(--color-border)] px-5 py-4">
            <h2 className="font-semibold text-[var(--color-text)]">Today’s timetable</h2>
            <p className="mt-1 text-sm text-muted">{displayDate(data.today)}</p>
          </header>
          {data.todaySchedule?.length ? (
            <div className="divide-y divide-[var(--color-border)]">
              {data.todaySchedule.map((entry) => (
                <div key={entry._id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <FiClock className="shrink-0 text-[var(--color-accent)]" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--color-text)]">{entry.subjectId?.name || "Class period"}</p>
                      <p className="truncate text-xs text-muted">{entry.teacherId?.name || "Teacher"}{entry.room ? ` · Room ${entry.room}` : ""}</p>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs text-muted">{entry.period?.startTime || `Period ${entry.periodOrder}`}{entry.period?.endTime ? `–${entry.period.endTime}` : ""}</span>
                </div>
              ))}
            </div>
          ) : <EmptyState title="No classes scheduled today" />}
        </Card>
        <Card className="overflow-hidden">
          <header className="border-b border-[var(--color-border)] px-5 py-4">
            <h2 className="font-semibold text-[var(--color-text)]">Latest notifications</h2>
            <p className="mt-1 text-sm text-muted">Announcements for your account and class</p>
          </header>
          {data.notifications?.length ? (
            <div className="divide-y divide-[var(--color-border)]">
              {data.notifications.map((notice) => (
                <article key={notice._id} className="px-5 py-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--color-text)]">{notice.title}</h3>
                    <time className="shrink-0 text-xs text-muted">{displayDate(notice.createdAt, { month: "short", day: "numeric" })}</time>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted">{notice.message}</p>
                </article>
              ))}
            </div>
          ) : <EmptyState icon={<FiBell />} title="No notifications yet" />}
        </Card>
      </div>
      <UpcomingEventsCard portalUser />
      <Card className="overflow-hidden">
        <header className="border-b border-[var(--color-border)] px-5 py-4">
          <h2 className="font-semibold text-[var(--color-text)]">Upcoming school events</h2>
        </header>
        {data.upcomingEvents?.length ? (
          <div className="divide-y divide-[var(--color-border)] sm:grid sm:grid-cols-2 sm:divide-y-0">
            {data.upcomingEvents.map((event) => (
              <div key={`${event.type}-${event._id}`} className="flex items-center gap-3 border-b border-[var(--color-border)] px-5 py-3.5 last:border-0">
                <Badge variant={event.type === "exam" ? "primary" : "warning"}>{event.type}</Badge>
                <p className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--color-text)]">{event.title}</p>
                <span className="shrink-0 text-xs text-muted">{displayDate(event.date)}</span>
              </div>
            ))}
          </div>
        ) : <EmptyState title="No upcoming events" />}
      </Card>
    </div>
  );
}

function PageContent({ page, data, month, setMonth, studentId, studentName, userRole, onRefresh }) {
  const [assignmentDetail, setAssignmentDetail] = useState(null);
  const [assignmentLoading, setAssignmentLoading] = useState(false);
  const [assignmentText, setAssignmentText] = useState("");
  const [assignmentFile, setAssignmentFile] = useState(null);
  const [submittingAssignment, setSubmittingAssignment] = useState(false);

  const openAssignment = async (item) => {
    setAssignmentLoading(true);
    try {
      const response = await API.get(`/portal/assignments/${item._id}`, { params: { studentId } });
      setAssignmentDetail(response.data.data);
      setAssignmentText(response.data.data.submission?.text || "");
      setAssignmentFile(null);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to load assignment");
    } finally {
      setAssignmentLoading(false);
    }
  };

  const submitPortalAssignment = async (markDone = false) => {
    if (!assignmentDetail) return false;
    const formData = new FormData();
    formData.append("text", assignmentText);
    formData.append("done", String(markDone));
    if (assignmentFile) formData.append("attachment", assignmentFile);
    setSubmittingAssignment(true);
    try {
      await API.post(
        `/portal/assignments/${assignmentDetail.assignment._id}/submissions?studentId=${encodeURIComponent(studentId)}`,
        formData,
      );
      notify.success("Assignment submitted");
      setAssignmentFile(null);
      onRefresh();
      await openAssignment(assignmentDetail.assignment);
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to submit assignment");
      return false;
    } finally {
      setSubmittingAssignment(false);
    }
  };

  const downloadSubmissionAttachment = async (attachment) => {
    try {
      const submission = assignmentDetail?.submission;
      if (!submission?._id) return;
      const response = await API.get(
        `/portal/assignments/${assignmentDetail.assignment._id}/submissions/${submission._id}/attachment/${encodeURIComponent(attachment.filename)}`,
        { params: { studentId }, responseType: "blob" },
      );
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.originalName || "submission";
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to download submission attachment");
    }
  };

  if (page === "dashboard") return <DashboardView data={data} />;
  if (page === "attendance") {
    return (
      <Card className="p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="font-semibold text-[var(--color-text)]">Monthly attendance</h2><p className="mt-1 text-sm text-muted">{data.summary?.present || 0} present · {data.summary?.absent || 0} absent · {data.summary?.percentage || 0}% attendance</p></div>
          <input aria-label="Attendance month" type="month" value={month} onChange={(event) => {
            if (event.target.value) setMonth(event.target.value);
          }} className="premium-form-control h-10 rounded-[var(--radius-control)] border px-3 text-sm" />
        </div>
        <AttendanceCalendar records={data.records || []} month={month} />
      </Card>
    );
  }
  if (page === "timetable") {
    const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    return (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {days.map((day) => {
          const entries = (data.entries || []).filter((entry) => entry.day === day);
          return (
            <Card key={day} className="overflow-hidden">
              <h2 className="border-b border-[var(--color-border)] px-5 py-4 font-semibold capitalize text-[var(--color-text)]">{day}</h2>
              {entries.length ? entries.map((entry) => {
                const period = entry.templateId?.periods?.find((item) => item.order === entry.periodOrder);
                return (
                  <div key={entry._id} className="flex justify-between gap-3 border-b border-[var(--color-border)] px-5 py-3 last:border-0">
                    <div><p className="text-sm font-medium text-[var(--color-text)]">{entry.subjectId?.name}</p><p className="mt-1 text-xs text-muted">{entry.teacherId?.name || "Teacher"}</p></div>
                    <span className="shrink-0 text-xs text-muted">{period?.startTime || `Period ${entry.periodOrder}`}</span>
                  </div>
                );
              }) : <p className="px-5 py-5 text-sm text-muted">No classes</p>}
            </Card>
          );
        })}
      </div>
    );
  }
  if (page === "assignments") {
    const detailAssignment = assignmentDetail?.assignment;
    const detailSubmission = assignmentDetail?.submission;
    const late = detailAssignment?.status === "overdue";
    const canSubmit = userRole === "student" &&
      detailAssignment?.status !== "closed" &&
      detailSubmission?.status !== "reviewed" &&
      (!late || detailAssignment?.allowLateSubmission);
    return (
      <>
        <Card className="overflow-hidden">
          {(data || []).length ? (
            <Table>
              <TableHead><TableRow><TableCell header>Assignment</TableCell><TableCell header>Subject</TableCell><TableCell header>Due date</TableCell><TableCell header>Status</TableCell><TableCell header>Attachment</TableCell><TableCell header>Action</TableCell></TableRow></TableHead>
              <TableBody>{data.map((item) => <TableRow key={item._id}>
                <TableCell><p className="font-semibold text-[var(--color-text)]">{item.title}</p>{item.description && <p className="mt-1 max-w-lg text-xs text-muted">{item.description}</p>}</TableCell>
                <TableCell>{item.subjectId?.name || "—"}</TableCell>
                <TableCell>{displayDate(item.dueDate)}</TableCell>
                <TableCell><Badge variant={item.studentStatus === "reviewed" ? "success" : item.studentStatus === "late" || item.studentStatus === "pending" ? "warning" : "primary"}>{item.studentStatus}</Badge></TableCell>
                <TableCell>{item.attachment?.filename ? <Button size="sm" variant="outline" onClick={async () => {
                try {
                  const response = await API.get(`/portal/assignments/${item._id}/attachment`, {
                    params: { studentId },
                    responseType: "blob",
                  });
                  const url = URL.createObjectURL(response.data);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = item.attachment.originalName || "classwork-attachment";
                  link.click();
                  URL.revokeObjectURL(url);
                } catch (error) {
                  notify.error(error.response?.data?.message || error.message || "Unable to download attachment");
                }
                }}>Download</Button> : "—"}</TableCell>
                <TableCell><Button size="sm" variant="outline" onClick={() => openAssignment(item)}>{userRole === "student" && item.studentStatus === "pending" ? "Open & submit" : "View"}</Button></TableCell>
              </TableRow>)}</TableBody>
            </Table>
          ) : <EmptyState icon={<FiFileText />} title="No assignments yet" description="Classwork will show its class, subject, and due date here." />}
        </Card>
        <FormDialog
          visible={Boolean(assignmentDetail)}
          onHide={() => setAssignmentDetail(null)}
          title={detailAssignment?.title || "Assignment"}
          subtitle={detailAssignment?.subjectId?.name || "Classwork"}
          saving={submittingAssignment}
          submitDisabled={!canSubmit || assignmentLoading}
          onSubmit={() => submitPortalAssignment(false)}
          footer={({ formId, close }) => (
            <div className="flex flex-wrap justify-end gap-2">
              {canSubmit && detailAssignment?.allowMarkAsDone && (
                <SecondaryButton disabled={submittingAssignment} onClick={() => submitPortalAssignment(true)}>Mark as done</SecondaryButton>
              )}
              <SecondaryButton disabled={submittingAssignment} onClick={close}>Close</SecondaryButton>
              {canSubmit && <Button type="submit" form={formId} loading={submittingAssignment}>{late ? "Submit late" : "Submit"}</Button>}
            </div>
          )}
        >
          {assignmentLoading ? <p role="status" className="text-sm text-muted">Loading assignment…</p> : detailAssignment && (
            <>
              <div className="rounded-control border border-[var(--color-border)] p-3">
                <p className="text-xs text-muted">Due date</p>
                <p className="mt-1 text-sm font-medium text-[var(--color-text)]">{displayDate(detailAssignment.dueDate)}</p>
              </div>
              <div className="rounded-control border border-[var(--color-border)] p-3">
                <p className="text-xs text-muted">Your status</p>
                <Badge variant={detailSubmission?.status === "reviewed" ? "success" : detailSubmission?.status === "late" || !detailSubmission ? "warning" : "primary"}>{detailSubmission?.status || "pending"}</Badge>
              </div>
              <div className="md:col-span-2">
                <h3 className="font-semibold text-[var(--color-text)]">Instructions</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{detailAssignment.description || "No additional instructions."}</p>
              </div>
              {detailAssignment.attachment?.filename && (
                <div className="md:col-span-2">
                  <Button size="sm" variant="outline" onClick={async () => {
                    try {
                      const response = await API.get(`/portal/assignments/${detailAssignment._id}/attachment`, { params: { studentId }, responseType: "blob" });
                      const url = URL.createObjectURL(response.data);
                      const link = document.createElement("a");
                      link.href = url;
                      link.download = detailAssignment.attachment.originalName || "classwork-attachment";
                      link.click();
                      URL.revokeObjectURL(url);
                    } catch (error) {
                      notify.error(error.response?.data?.message || "Unable to download assignment attachment");
                    }
                  }}>Download assignment attachment</Button>
                </div>
              )}
              {userRole === "student" && detailSubmission?.status !== "reviewed" && (
                <>
                  <label className="premium-field block md:col-span-2" htmlFor="assignment-submission-text">
                    <span className="premium-field-label mb-1.5 block">Your response</span>
                    <textarea
                      id="assignment-submission-text"
                      maxLength={10000}
                      rows={5}
                      value={assignmentText}
                      onChange={(event) => setAssignmentText(event.target.value)}
                      disabled={!canSubmit}
                      className="premium-form-control w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm disabled:opacity-60"
                    />
                  </label>
                  <label className="premium-field block md:col-span-2" htmlFor="assignment-submission-file">
                    <span className="premium-field-label mb-1.5 block">Optional attachment (PDF, JPG, PNG, or WebP; up to 10 MB)</span>
                    <input
                      id="assignment-submission-file"
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp"
                      disabled={!canSubmit}
                      onChange={(event) => setAssignmentFile(event.target.files?.[0] || null)}
                      className="premium-form-control w-full rounded-[var(--radius-control)] border p-2 text-sm disabled:opacity-60"
                    />
                  </label>
                  {!canSubmit && detailAssignment.status !== "closed" && late && !detailAssignment.allowLateSubmission && (
                    <p role="status" className="text-sm text-danger md:col-span-2">Late submissions are not allowed for this assignment.</p>
                  )}
                  {!canSubmit && detailAssignment.status === "closed" && (
                    <p role="status" className="text-sm text-muted md:col-span-2">This assignment is closed.</p>
                  )}
                </>
              )}
              {detailSubmission?.attachments?.length > 0 && (
                <div className="md:col-span-2">
                  <h3 className="font-semibold text-[var(--color-text)]">Your attachments</h3>
                  <div className="mt-2 flex flex-wrap gap-2">{detailSubmission.attachments.map((file) => (
                    <Button key={file.filename} size="sm" variant="outline" onClick={() => downloadSubmissionAttachment(file)}>{file.originalName}</Button>
                  ))}</div>
                </div>
              )}
              {(detailSubmission?.teacherComment || detailSubmission?.marks != null) && (
                <div className="rounded-control border border-[var(--color-border)] p-3 md:col-span-2">
                  <p className="text-xs text-muted">Teacher comment</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--color-text)]">{detailSubmission.teacherComment || "No comment provided."}</p>
                  {detailSubmission.marks != null && <p className="mt-2 text-sm font-medium text-[var(--color-text)]">Marks: {detailSubmission.marks}{detailAssignment.maxMarks == null ? "" : ` / ${detailAssignment.maxMarks}`}</p>}
                </div>
              )}
              {userRole === "parent" && <p className="text-sm text-muted md:col-span-2">Parents can view submission status but cannot submit work.</p>}
            </>
          )}
        </FormDialog>
      </>
    );
  }
  if (page === "results") {
    return (
      <Card className="overflow-hidden">
        {(data || []).length ? (
          <Table>
            <TableHead><TableRow><TableCell header>Exam</TableCell><TableCell header>Total</TableCell><TableCell header>Percentage</TableCell><TableCell header>Grade / rank</TableCell><TableCell header>Result</TableCell><TableCell header>Report card</TableCell></TableRow></TableHead>
            <TableBody>{data.map((result) => <TableRow key={result._id}><TableCell><p className="font-semibold text-[var(--color-text)]">{result.examId?.name || "Exam"}</p><p className="mt-1 text-xs text-muted">{result.examTypeId?.name || ""}</p></TableCell><TableCell>{result.total} / {result.maxTotal}</TableCell><TableCell>{result.percentage}%</TableCell><TableCell>{result.grade} · #{result.rank}</TableCell><TableCell><Badge variant={result.isPassed ? "success" : "danger"}>{result.isPassed ? "Pass" : "Needs improvement"}</Badge></TableCell><TableCell><Button size="sm" variant="outline" onClick={async () => {
              try {
                const response = await API.get(`/portal/results/${result.examId?._id}/report-card`, {
                  params: { studentId },
                });
                await downloadReportCardsPdf([response.data.data], `${studentName || "student"}-${result.examId?.name || "report"}`);
              } catch (error) {
                notify.error(error.response?.data?.message || error.message || "Unable to download report card");
              }
            }}>Download</Button></TableCell></TableRow>)}</TableBody>
          </Table>
        ) : <EmptyState icon={<FiBookOpen />} title="No published results" description="Report cards appear after the school publishes exam results." />}
      </Card>
    );
  }
  if (page === "fees") {
    return (
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2"><StatCard label="Paid" value={money(data.paid)} icon={<FiDollarSign />} /><StatCard label="Amount due" value={money(data.due)} icon={<FiDollarSign />} /></div>
        <Card className="overflow-hidden">
          {(data.invoices || []).length ? (
            <Table>
              <TableHead><TableRow><TableCell header>Invoice</TableCell><TableCell header>Due date</TableCell><TableCell header>Amount</TableCell><TableCell header>Paid</TableCell><TableCell header>Balance</TableCell><TableCell header>Status</TableCell></TableRow></TableHead>
              <TableBody>{data.invoices.map((fee) => <TableRow key={fee._id}><TableCell><p className="font-semibold text-[var(--color-text)]">{fee.title}</p><p className="mt-1 text-xs text-muted">{fee.academicYear}</p></TableCell><TableCell>{displayDate(fee.dueDate)}</TableCell><TableCell>{fee.concessionAmount > 0 && <><p className="text-xs text-muted line-through">{money(fee.grossAmount, fee.currency)}</p><p className="text-xs text-success">Discount: −{money(fee.concessionAmount, fee.currency)}</p></>}{money(fee.amount, fee.currency)}</TableCell><TableCell>{money(fee.paidAmount, fee.currency)}</TableCell><TableCell>{money(fee.balance, fee.currency)}</TableCell><TableCell><Badge variant={fee.status === "paid" ? "success" : fee.status === "partial" ? "warning" : "danger"}>{fee.status}</Badge></TableCell></TableRow>)}</TableBody>
            </Table>
          ) : <EmptyState icon={<FiDollarSign />} title="No invoices available" />}
        </Card>
      </div>
    );
  }
  if (page === "notifications") {
    return (
      <div className="space-y-3">
        <CommunicationPreferences />
        {(data || []).length ? data.map((item) => (
          <Card key={item._id} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="font-semibold text-[var(--color-text)]">{item.title}</h2><time className="text-xs text-muted">{displayDate(item.createdAt)}</time></div>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted">{item.message}</p>
            <p className="mt-3 text-xs capitalize text-muted">{item.category?.replace("_", " ") || "School update"}</p>
          </Card>
        )) : <Card><EmptyState icon={<FiBell />} title="You are all caught up" /></Card>}
      </div>
    );
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-5 sm:p-6">
        <div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent)]"><FiUser /></span><div><h2 className="font-semibold text-[var(--color-text)]">Account</h2><p className="text-sm text-muted">{data.account?.role}</p></div></div>
        <dl className="mt-5 space-y-3 text-sm"><div><dt className="text-muted">Name</dt><dd className="mt-0.5 font-medium text-[var(--color-text)]">{data.account?.name}</dd></div><div><dt className="text-muted">Email</dt><dd className="mt-0.5 break-all font-medium text-[var(--color-text)]">{data.account?.email}</dd></div></dl>
        <Link to="/change-password" className="mt-5 inline-flex text-sm font-semibold text-[var(--color-primary)]">Change password</Link>
      </Card>
      {data.student && <Card className="p-5 sm:p-6"><h2 className="font-semibold text-[var(--color-text)]">Student details</h2><dl className="mt-5 grid gap-4 sm:grid-cols-2">{Object.entries({
        Student: data.student.name,
        Class: [data.student.className, data.student.section].filter(Boolean).join(" · "),
        "Admission number": data.student.admissionNo,
        "Roll number": data.student.rollNumber,
        Gender: data.student.gender,
        "Date of birth": displayDate(data.student.dateOfBirth),
      }).map(([label, value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="mt-1 text-sm font-medium text-[var(--color-text)]">{value || "—"}</dd></div>)}</dl></Card>}
    </div>
  );
}

export default function PortalPage({ page, title }) {
  const { children, selectedStudentId, childrenStatus, childrenError } = useSelector((state) => state.portal);
  const user = useSelector((state) => state.auth.user);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [month, setMonth] = useState(currentMonth);
  const [refresh, setRefresh] = useState(0);
  const childId = selectedStudentId || children[0]?._id;
  const config = pageConfig[page];
  const child = useMemo(() => children.find((item) => item._id === childId), [children, childId]);
  const childrenLoading = childrenStatus === "loading" || childrenStatus === "idle";
  const pageLoading = page === "notifications"
    ? loading
    : childrenLoading || (childrenStatus === "succeeded" && Boolean(childId) && loading);
  const pageError = page !== "notifications" && childrenStatus === "failed"
    ? childrenError || "Unable to load linked students"
    : error;

  useEffect(() => {
    if (page !== "notifications" && (childrenStatus === "loading" || childrenStatus === "idle")) return undefined;
    if (page !== "notifications" && (childrenStatus === "failed" || !childId)) return undefined;
    let active = true;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const params = page === "notifications" ? {} : { studentId: childId };
        if (page === "attendance") params.month = month;
        const endpoint = page === "notifications"
          ? "/notifications/my"
          : `/portal/${config.endpoint}`;
        const response = await API.get(endpoint, { params });
        if (active) setData(response.data.data);
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.message || "Unable to load portal information");
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [childrenError, childrenStatus, childId, config.endpoint, month, page, refresh, user?.id]);

  if (pageLoading) return <LoadingView title={title} description={config.description} />;
  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={title}
        description={config.description}
        breadcrumbs={["Portal", title]}
        actions={page === "dashboard" && data?.school?.schoolName ? (
          <Badge variant="primary">{data.school.schoolName}</Badge>
        ) : null}
      />
      {pageError ? (
        <Card><EmptyState title="Unable to load portal information" description={pageError} action={<Button variant="outline" onClick={() => window.location.reload()}>Reload</Button>} /></Card>
      ) : !child && page !== "notifications" ? (
        <Card><EmptyState icon={<FiUser />} title="No active student profiles linked" description="Ask the school administrator to create your portal account and link your student profile." /></Card>
      ) : data ? (
        <PageContent
          page={page}
          data={data}
          month={month}
          setMonth={setMonth}
          studentId={childId}
          studentName={child?.name}
          userRole={user?.role}
          onRefresh={() => setRefresh((value) => value + 1)}
        />
      ) : <Card><EmptyState title="No information available" /></Card>}
    </section>
  );
}
