import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useSearchParams } from "react-router-dom";
import { FiCalendar, FiCheck, FiChevronLeft, FiChevronRight, FiClock, FiLogIn, FiLogOut, FiX } from "react-icons/fi";
import API from "../services/api";
import FormDialog from "../components/UI/FormDialog";
import IconButton from "../components/UI/IconButton";
import Input from "../components/UI/Input";
import LeaveBalanceDrawer from "../components/LeaveBalanceDrawer";
import MonthCalendarGrid from "../components/MonthCalendarGrid";
import PageHeader from "../components/UI/PageHeader";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import Select from "../components/UI/Select";
import StatCard from "../components/UI/StatCard";
import StatusBadge from "../components/UI/StatusBadge";
import { formatStaffHrStatus } from "../utils/staffHr";
import { formatPaise } from "../utils/payrollMoney";
import { notify } from "../utils/toast.jsx";

const blankLeave = {
  leaveTypeId: "",
  fromDate: "",
  toDate: "",
  reason: "",
  halfDay: false,
  halfDaySession: "first",
};
const emptyCalendarDays = [];

export default function MyHRPage() {
  const user = useSelector((state) => state.auth.user);
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveForm, setLeaveForm] = useState(blankLeave);
  const [leaveFile, setLeaveFile] = useState(null);
  const [historyYear, setHistoryYear] = useState(String(new Date().getFullYear()));
  const [detailHistory, setDetailHistory] = useState({ year: "", requests: [] });
  const [monthAnchor, setMonthAnchor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedAttendanceDay, setSelectedAttendanceDay] = useState(null);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [payslips, setPayslips] = useState([]);
  const [payslipsLoading, setPayslipsLoading] = useState(false);
  const loadedOnce = useRef(false);
  const payrollEnabled = user?.moduleAvailability?.payroll === true;

  const loadData = useCallback(async () => {
    if (!loadedOnce.current) setLoading(true);
    setCalendarLoading(true);
    setError("");
    try {
      const response = await API.get("/staff-hr/my", {
        params: { month: monthAnchor.getMonth() + 1, year: monthAnchor.getFullYear() },
      });
      setData(response.data.data);
      loadedOnce.current = true;
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to load your HR information";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
      setCalendarLoading(false);
    }
  }, [monthAnchor]);

  useEffect(() => {
    const timer = window.setTimeout(loadData, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  useEffect(() => {
    if (!payrollEnabled) {
      return undefined;
    }
    let active = true;
    setPayslipsLoading(true);
    API.get("/payroll/my/payslips")
      .then((response) => {
        if (active) setPayslips(response.data.data || []);
      })
      .catch((requestError) => {
        if (active) notify.error(requestError.response?.data?.message || "Unable to load your payslips");
      })
      .finally(() => {
        if (active) setPayslipsLoading(false);
      });
    return () => { active = false; };
  }, [payrollEnabled, user?.branchId]);

  const requestedEmployeeId = searchParams.get("employee") || "";
  const selfDrawerVisible = Boolean(
    requestedEmployeeId && data?.employee?._id &&
    String(data.employee._id) === requestedEmployeeId,
  );
  const detailRequests = detailHistory.year === historyYear ? detailHistory.requests : [];
  const historyLoading = Boolean(
    selfDrawerVisible && /^\d{4}$/.test(historyYear) && detailHistory.year !== historyYear,
  );
  const openBalanceDrawer = () => {
    if (!data?.employee?._id) return;
    const next = new URLSearchParams(searchParams);
    next.set("employee", String(data.employee._id));
    setSearchParams(next);
    setHistoryYear(data.today?.slice(0, 4) || String(new Date().getFullYear()));
  };
  const closeBalanceDrawer = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("employee");
    setSearchParams(next);
  };

  useEffect(() => {
    if (!data?.employee?._id || !requestedEmployeeId || selfDrawerVisible) return;
    const next = new URLSearchParams(searchParams);
    next.delete("employee");
    setSearchParams(next, { replace: true });
  }, [data?.employee?._id, requestedEmployeeId, selfDrawerVisible, searchParams, setSearchParams]);

  useEffect(() => {
    if (!selfDrawerVisible || !/^\d{4}$/.test(historyYear)) {
      return undefined;
    }
    let active = true;
    API.get("/staff-hr/leave/my-history", { params: { year: historyYear } })
      .then((response) => {
        if (active) setDetailHistory({ year: historyYear, requests: response.data.data || [] });
      })
      .catch((requestError) => {
        if (!active) return;
        setDetailHistory({ year: historyYear, requests: [] });
        notify.error(requestError.response?.data?.message || "Unable to load your leave history");
      });
    return () => { active = false; };
  }, [historyYear, selfDrawerVisible]);

  const rawTodayRecord = data?.todayRecord;
  const calendarDays = data?.calendarDays || emptyCalendarDays;
  const calendarByDate = useMemo(() => new Map(calendarDays.map((day) => [day.date, day])), [calendarDays]);
  const todayEmploymentStatus = calendarDays.find((day) => day.date === data?.today)?.employmentStatus;
  const outsideEmploymentToday = ["not_joined", "left"].includes(todayEmploymentStatus);
  const todayRecord = outsideEmploymentToday ? null : rawTodayRecord;
  const monthTitle = monthAnchor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const attendanceSummary = useMemo(() => {
    const counts = { present: 0, absent: 0, late: 0, half_day: 0, on_leave: 0 };
    calendarDays.forEach((day) => {
      if (Object.prototype.hasOwnProperty.call(counts, day.status)) counts[day.status] += 1;
    });
    return counts;
  }, [calendarDays]);
  const hasCalendarData = calendarDays.some((day) => day.status || day.dayOff);
  const shiftMonth = (amount) => {
    setSelectedAttendanceDay(null);
    setMonthAnchor((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
  };
  const showCurrentMonth = () => {
    setSelectedAttendanceDay(null);
    const now = new Date();
    setMonthAnchor(new Date(now.getFullYear(), now.getMonth(), 1));
  };
  const selectAttendanceDay = (date, meta) => {
    if (!meta.isCurrentMonth) return;
    setSelectedAttendanceDay(calendarByDate.get(date) || { date, status: null, checkIn: null, checkOut: null, dayOff: null });
  };
  const checkInLabel = !todayRecord?.checkIn ? "Check in" : todayRecord?.checkOut ? "Checked out" : "Check out";
  const checkInIcon = !todayRecord?.checkIn ? <FiLogIn aria-hidden="true" /> : <FiLogOut aria-hidden="true" />;
  const todayStatus = outsideEmploymentToday
    ? todayEmploymentStatus
    : todayRecord?.status || "not_marked";
  const canCheckInToday = todayEmploymentStatus ? todayEmploymentStatus === "employed" : true;
  const canCheckIn = Boolean(data?.checkInEnabled && !todayRecord?.checkIn && canCheckInToday);
  const canCheckOut = Boolean(data?.checkInEnabled && todayRecord?.checkIn && !todayRecord?.checkOut && canCheckInToday);
  const startCheckIn = async () => {
    setSaving(true);
    try {
      const action = canCheckIn ? "check-in" : "check-out";
      await API.post(`/staff-hr/${action}`);
      notify.success(canCheckIn ? "Checked in successfully" : "Checked out successfully");
      await loadData();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to record attendance");
    } finally {
      setSaving(false);
    }
  };

  const openLeaveForm = () => {
    setLeaveFile(null);
    const joiningDate = String(data?.employee?.joiningDate || "").slice(0, 10);
    const initialDate = data?.today && joiningDate > data.today ? joiningDate : data?.today || "";
    setLeaveForm({
      ...blankLeave,
      leaveTypeId: data?.leaveBalances?.find((type) => type.active)?._id || "",
      fromDate: initialDate,
      toDate: initialDate,
    });
    setLeaveOpen(true);
  };
  const submitLeave = async () => {
    setSaving(true);
    try {
      const formData = new FormData();
      Object.entries(leaveForm).forEach(([key, value]) => formData.append(key, String(value)));
      if (leaveFile) formData.append("attachment", leaveFile);
      await API.post("/staff-hr/leave/requests", formData);
      notify.success("Leave request submitted");
      setLeaveOpen(false);
      setLeaveForm(blankLeave);
      await loadData();
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to submit leave request");
      return false;
    } finally {
      setSaving(false);
    }
  };
  const cancelRequest = async (request) => {
    try {
      await API.patch(`/staff-hr/leave/requests/${request._id}/cancel`, {});
      notify.success("Leave request cancelled");
      await loadData();
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to cancel leave request");
    }
  };
  const downloadAttachment = async (request) => {
    try {
      const response = await API.get(`/staff-hr/leave/requests/${request._id}/attachment`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = request.attachmentName || "leave-attachment";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to download attachment");
    }
  };
  const downloadPayslip = async (payslip) => {
    try {
      const response = await API.get(`/payroll/my/payslips/${payslip.runId}.pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `payslip-${payslip.month}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to download payslip");
    }
  };

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="My HR"
        subtitle="Your attendance, leave balance, and leave requests."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "My HR"]}
        actions={(
          (canCheckIn || canCheckOut) && <PrimaryButton onClick={startCheckIn} loading={saving} icon={checkInIcon}>{checkInLabel}</PrimaryButton>
        )}
      />
      {error && <div role="alert" className="rounded-card border border-danger/20 bg-danger/10 p-4 text-sm text-danger">{error}</div>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Today's attendance" value={formatStaffHrStatus(todayStatus)} loading={loading} icon={<FiCheck />} />
        <StatCard label="Check-in time" value={todayRecord?.checkIn ? new Date(todayRecord.checkIn).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"} loading={loading} icon={<FiLogIn />} />
        <StatCard label="Check-out time" value={todayRecord?.checkOut ? new Date(todayRecord.checkOut).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"} loading={loading} icon={<FiLogOut />} />
      </div>
      {data && !data.checkInEnabled && <p className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-sm text-muted">Employee self check-in is currently disabled by your school.</p>}

      {payrollEnabled && (
        <section className="overflow-hidden rounded-card border border-[var(--color-border)] bg-[var(--color-card)] shadow-card">
          <div className="border-b border-[var(--color-border)] p-4 sm:p-5">
            <h2 className="premium-heading font-semibold">My payslips</h2>
          </div>
          {payslipsLoading ? (
            <p className="p-5 text-sm text-muted">Loading payslips…</p>
          ) : payslips.length ? (
            <div className="divide-y divide-[var(--color-border)]">
              {payslips.map((payslip) => (
                <article key={payslip.runId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                  <div>
                    <p className="font-medium text-[var(--color-text)]">{payslip.month}</p>
                    <p className="mt-1 text-sm text-muted">Net pay: {formatPaise(payslip.netPaise)}</p>
                    <p className="mt-1 text-xs text-muted">Paid days: {payslip.paidDays} · LOP days: {payslip.lopDays}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge>{payslip.status}</StatusBadge>
                    <SecondaryButton onClick={() => downloadPayslip(payslip)}>Download payslip</SecondaryButton>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="p-5 text-sm text-muted">Approved payslips will appear here.</p>
          )}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><h2 className="premium-heading text-lg font-semibold">Leave balance</h2><FiCalendar className="text-[var(--color-accent)]" aria-hidden="true" /></div>
          <PrimaryButton onClick={openLeaveForm} icon={<FiCalendar aria-hidden="true" />}>Apply leave</PrimaryButton>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {(data?.leaveBalances || []).map((balance) => (
            (() => {
              const remaining = Number(balance.balance || 0);
              const used = Number(balance.used || 0);
              const configuredTotal = Number(balance.opening || 0) +
                Number(balance.accrued || 0) + Number(balance.adjusted || 0);
              const total = Math.max(configuredTotal, Number(balance.daysPerYear || 0), remaining + used, 0);
              const usedPercent = total > 0 ? Math.min(100, Math.max(0, used / total * 100)) : 0;
              const pending = (data?.leaveRequests || [])
                .filter((request) => request.status === "pending" &&
                  String(request.leaveTypeId?._id || request.leaveTypeId) === String(balance._id))
                .reduce((sum, request) => sum + Number(request.days || 0), 0);
              const tone = remaining <= 0
                ? { text: "text-[var(--color-danger)]", bar: "bg-[var(--color-danger)]" }
                : total > 0 && remaining / total <= 0.2
                  ? { text: "text-[var(--color-warning)]", bar: "bg-[var(--color-warning)]" }
                  : { text: "text-[var(--color-success)]", bar: "bg-[var(--color-success)]" };
              return (
                <button
                  key={balance._id}
                  type="button"
                  onClick={openBalanceDrawer}
                  className="w-full rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-left shadow-card transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-semibold text-[var(--color-text)]">{balance.name}</h3>
                    <span className="rounded-full bg-[var(--color-app-bg)] px-2 py-1 text-xs text-muted">{balance.paid ? "Paid" : "Unpaid"}</span>
                  </div>
                  <p className={`mt-3 flex items-baseline gap-1.5 ${tone.text}`}>
                    <span className="text-3xl font-bold tabular-nums">{remaining}</span>
                    <span className="text-sm">of {total} days</span>
                  </p>
                  <div
                    className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--color-app-bg)]"
                    role="progressbar"
                    aria-label={`${balance.name} leave used`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(usedPercent)}
                  >
                    <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${usedPercent}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-muted">Used {used}, Pending {pending}</p>
                  {balance.prorationNote && <p className="mt-1 text-xs text-muted">{balance.prorationNote}</p>}
                </button>
              );
            })()
          ))}
          {!loading && !data?.leaveBalances?.length && <p className="text-sm text-muted">No leave types apply to your role yet.</p>}
        </div>
      </section>

      <section className="overflow-hidden rounded-card border border-[var(--color-border)] bg-[var(--color-card)] shadow-card">
        <div className="border-b border-[var(--color-border)] p-4 sm:p-5"><h2 className="premium-heading font-semibold">My leave requests</h2></div>
        {loading ? <p className="p-5 text-sm text-muted">Loading leave requests…</p> : (data?.leaveRequests || []).length ? (
          <div className="divide-y divide-[var(--color-border)]">
            {data.leaveRequests.map((request) => (
              <article key={request._id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div>
                  <p className="font-medium">{request.leaveTypeId?.name || "Leave"} · {request.days} day(s)</p>
                  <p className="mt-1 text-sm text-muted">{request.fromDate} to {request.toDate}</p>
                  <p className="mt-1 text-sm text-muted">{request.reason}</p>
                  {request.remarks && <p className="mt-1 text-sm text-muted">Decision note: {request.remarks}</p>}
                  {request.attachment && <button type="button" className="mt-2 text-sm font-medium text-primary-700 underline" onClick={() => downloadAttachment(request)}>Download attachment</button>}
                </div>
                <div className="flex items-center gap-3"><StatusBadge>{request.status}</StatusBadge>
                  {["pending", "approved"].includes(request.status) && request.fromDate > data.today && <SecondaryButton onClick={() => cancelRequest(request)}>Cancel</SecondaryButton>}
                </div>
              </article>
            ))}
          </div>
        ) : <p className="p-5 text-sm text-muted">You have not submitted any leave requests.</p>}
      </section>

      <section className="overflow-hidden rounded-card border border-[var(--color-border)] bg-[var(--color-card)] shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] p-4 sm:p-5">
          <div className="flex items-center gap-2"><FiClock className="text-[var(--color-accent)]" aria-hidden="true" /><h2 className="premium-heading font-semibold">Attendance this month</h2></div>
          <div className="flex items-center gap-1">
            <IconButton icon={<FiChevronLeft aria-hidden="true" />} aria-label="Previous month" size="sm" onClick={() => shiftMonth(-1)} />
            <IconButton icon={<FiChevronRight aria-hidden="true" />} aria-label="Next month" size="sm" onClick={() => shiftMonth(1)} />
            <SecondaryButton className="min-h-9 px-3" onClick={showCurrentMonth}>Today</SecondaryButton>
            <h3 className="ml-2 min-w-32 text-right font-semibold text-[var(--color-text)]">{monthTitle}</h3>
          </div>
        </div>
        <div className="space-y-4 p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label={`Attendance summary for ${monthTitle}`}>
            {[
              ["Present", attendanceSummary.present],
              ["Absent", attendanceSummary.absent],
              ["Late", attendanceSummary.late],
              ["Half day", attendanceSummary.half_day],
              ["Leave days", attendanceSummary.on_leave],
            ].map(([label, count]) => (
              <div key={label} className="rounded-[var(--radius-control)] bg-[var(--color-app-bg)] px-3 py-2">
                <p className="text-xs text-muted">{label}</p>
                <p className="mt-1 font-semibold tabular-nums text-[var(--color-text)]">{count}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted" aria-label="Attendance legend">
            {["present", "absent", "late", "half_day", "on_leave"].map((status) => (
              <span key={status} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] px-2.5 py-1">
                <span className={`h-2 w-2 rounded-full ${status === "present" ? "bg-[var(--color-success)]" : status === "absent" ? "bg-[var(--color-danger)]" : status === "late" || status === "half_day" ? "bg-[var(--color-warning)]" : "bg-[var(--color-accent)]"}`} />
                {formatStaffHrStatus(status)}
              </span>
            ))}
            <span className="rounded-full border border-[var(--color-border)] px-2.5 py-1">Holiday / weekly off</span>
          </div>
          {!calendarLoading && !hasCalendarData && <p className="text-sm text-muted">No attendance records for this month.</p>}
          {calendarLoading ? (
            <div className="space-y-3" aria-label="Loading attendance calendar" aria-busy="true">
              <div className="grid grid-cols-7 gap-2">{Array.from({ length: 7 }, (_, index) => <div key={index} className="h-4 animate-pulse rounded bg-[var(--color-app-bg)]" />)}</div>
              <div className="grid grid-cols-7 gap-2">{Array.from({ length: 35 }, (_, index) => <div key={index} className="h-24 animate-pulse rounded border border-[var(--color-border)] bg-[var(--color-app-bg)]" />)}</div>
            </div>
          ) : (
            <MonthCalendarGrid
              month={monthAnchor}
              today={data?.today || ""}
              onDayClick={selectAttendanceDay}
              getDayClassName={(date) => {
                const day = calendarByDate.get(date);
                if (day?.dayOff?.isHoliday || day?.status === "holiday") return "bg-amber-50/60 dark:bg-amber-950/10";
                if (day?.dayOff?.isWeeklyOff || day?.status === "weekly_off") return "bg-[var(--color-app-bg)]";
                return "";
              }}
              renderDay={(date, meta) => {
                if (!meta.isCurrentMonth) return null;
                const day = calendarByDate.get(date);
                const isFuture = Boolean(data?.today && date > data.today);
                const outsideEmployment = ["not_joined", "left"].includes(day?.employmentStatus);
                const status = outsideEmployment
                  ? day.employmentStatus
                  : !isFuture && day?.status && !["holiday", "weekly_off"].includes(day.status)
                    ? day.status
                    : "";
                const dayOffTitle = day?.dayOff?.title ||
                  (day?.status === "holiday" ? "Holiday" : day?.status === "weekly_off" ? "Weekly off" : "");
                const tone = status === "present" ? "success"
                  : status === "absent" ? "danger"
                    : status === "late" || status === "half_day" ? "warning" : "info";
                return (
                  <div className="space-y-1">
                    {dayOffTitle && <p className="truncate rounded px-1 text-[10px] font-medium text-[var(--color-text)]" title={dayOffTitle}>{dayOffTitle}</p>}
                    {status && <StatusBadge tone={tone}>{formatStaffHrStatus(status)}</StatusBadge>}
                  </div>
                );
              }}
            />
          )}
        </div>
      </section>

      {selectedAttendanceDay && (
        <div className="fixed bottom-6 right-6 z-50 w-[min(22rem,calc(100vw-3rem))] rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 shadow-xl" role="dialog" aria-label={`Attendance details for ${selectedAttendanceDay.date}`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-[var(--color-text)]">{selectedAttendanceDay.date}</p>
              <p className="mt-1 text-sm text-muted">{formatStaffHrStatus(selectedAttendanceDay.status)}</p>
            </div>
            <IconButton icon={<FiX aria-hidden="true" />} aria-label="Close attendance details" size="sm" onClick={() => setSelectedAttendanceDay(null)} />
          </div>
          {selectedAttendanceDay.dayOff?.title && <p className="mt-3 text-sm text-muted">{selectedAttendanceDay.dayOff.title}</p>}
          <p className="mt-3 text-sm text-muted">
            Check-in: {selectedAttendanceDay.checkIn ? new Date(selectedAttendanceDay.checkIn).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
            {" · "}Check-out: {selectedAttendanceDay.checkOut ? new Date(selectedAttendanceDay.checkOut).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
          </p>
        </div>
      )}

      <FormDialog visible={leaveOpen} onHide={() => setLeaveOpen(false)} title="Apply for leave" subtitle="Holidays and weekly offs are automatically excluded from the day count." onSubmit={submitLeave} saving={saving} submitLabel="Submit request">
        <Select label="Leave type *" required value={leaveForm.leaveTypeId} onChange={(event) => setLeaveForm((current) => ({ ...current, leaveTypeId: event.target.value }))}>
          <option value="">Choose leave type</option>
          {(data?.leaveBalances || []).map((type) => <option key={type._id} value={type._id}>{type.name} · {type.balance} available</option>)}
        </Select>
        <Input label="From *" required type="date" min={String(data?.employee?.joiningDate || "").slice(0, 10)} max={String(data?.employee?.leavingDate || "").slice(0, 10) || undefined} value={leaveForm.fromDate} onChange={(event) => setLeaveForm((current) => ({ ...current, fromDate: event.target.value, toDate: current.toDate < event.target.value ? event.target.value : current.toDate }))} />
        <Input label="To *" required type="date" min={leaveForm.fromDate || String(data?.employee?.joiningDate || "").slice(0, 10)} max={String(data?.employee?.leavingDate || "").slice(0, 10) || undefined} value={leaveForm.toDate} onChange={(event) => setLeaveForm((current) => ({ ...current, toDate: event.target.value }))} />
        <Select label="Half day" value={String(leaveForm.halfDay)} onChange={(event) => setLeaveForm((current) => ({ ...current, halfDay: event.target.value === "true" }))}><option value="false">No</option><option value="true">Yes</option></Select>
        {leaveForm.halfDay && <Select label="Half-day session" value={leaveForm.halfDaySession} onChange={(event) => setLeaveForm((current) => ({ ...current, halfDaySession: event.target.value }))}><option value="first">First half</option><option value="second">Second half</option></Select>}
        <div className="md:col-span-2"><Input label="Reason *" required maxLength={1000} value={leaveForm.reason} onChange={(event) => setLeaveForm((current) => ({ ...current, reason: event.target.value }))} /></div>
        <label className="premium-field block md:col-span-2">
          <span className="premium-field-label mb-1.5 block">Supporting document</span>
          <input type="file" accept=".pdf,image/jpeg,image/png" onChange={(event) => setLeaveFile(event.target.files?.[0] || null)} className="premium-form-control w-full rounded-[var(--radius-control)] border px-3 py-2 text-sm" />
          <span className="premium-field-hint mt-1.5 block">PDF, JPG, or PNG; maximum 5 MB. Required only when your leave rules say so.</span>
        </label>
      </FormDialog>

      <LeaveBalanceDrawer
        visible={selfDrawerVisible}
        onHide={closeBalanceDrawer}
        employee={selfDrawerVisible ? data?.employee : null}
        balances={selfDrawerVisible ? data?.leaveBalances || [] : []}
        requests={detailRequests}
        year={historyYear}
        onYearChange={setHistoryYear}
        historyLoading={historyLoading}
      />
    </section>
  );
}
