import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import API from "../services/api";
import { exportToExcel } from "../utils/exportExcel";
import { notify } from "../utils/toast.jsx";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import Select from "../components/ui/Select";
import Badge from "../components/ui/Badge";
import EmptyState from "../components/ui/EmptyState";
import { Table, TableHead, TableBody, TableRow, TableCell, TableSkeleton } from "../components/ui";
import PageHeader from "../components/UI/PageHeader";
import Can from "../components/Can";
import { usePermission } from "../features/auth/permissions";

const currentPeriod = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};
const displayDate = (date) => new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export default function StudentAttendanceHistory() {
  const user = useSelector((state) => state.auth.user);
  const canEditAttendance = usePermission("attendance", "edit");
  const [period, setPeriod] = useState(currentPeriod);
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState("");
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [mobileEnabled, setMobileEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingSetting, setSavingSetting] = useState(false);
  const [error, setError] = useState("");
  const [classesLoading, setClassesLoading] = useState(true);
  const [year, month] = useMemo(() => period.split("-").map(Number), [period]);
  const isStaff = user?.role === "admin" || user?.role === "teacher";

  useEffect(() => {
    if (!isStaff) return;
    let active = true;
    const loadFilters = async () => {
      try {
        const classResponse = await API.get("/attendance/classes");
        if (!active) return;
        setClasses(classResponse.data.data || []);
        if (user.role === "admin") {
          try {
            const settingResponse = await API.get("/attendance/settings/notifications");
            if (active) setMobileEnabled(Boolean(settingResponse.data.data?.mobileNotificationsEnabled));
          } catch (settingError) {
            if (active) notify.error(settingError.response?.data?.message || "Unable to load mobile alert settings");
          }
        }
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.message || "Failed to load attendance filters");
      } finally {
        if (active) setClassesLoading(false);
      }
    };
    loadFilters();
    return () => { active = false; };
  }, [isStaff, user?.role]);

  useEffect(() => {
    if (isStaff && !classId) return;
    let active = true;
    const loadAttendance = async () => {
      setLoading(true); setError("");
      try {
        if (isStaff) {
          const response = await API.get("/attendance/report", { params: { classId, month, year } });
          if (!active) return;
          const reportRows = (response.data.data || []).flatMap((attendance) => attendance.records.map((record) => ({
            date: attendance.date,
            subject: attendance.subjectId?.name || "",
            name: record.studentName || "",
            studentId: record.studentId?._id || "",
            rollNumber: record.studentId?.rollNumber || "",
            class: classes.find((schoolClass) => schoolClass._id === classId),
            status: record.status,
          })));
          setRows(reportRows); setSummary(response.data.summary);
        } else {
          const response = await API.get("/attendance/my", { params: { month, year } });
          if (!active) return;
          setRows(response.data.data || []); setSummary(response.data.summary);
        }
      } catch (requestError) {
        if (active) {
          setError(requestError.response?.data?.message || "Failed to load attendance history");
          setRows([]); setSummary(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAttendance();
    return () => { active = false; };
  }, [user?.role, isStaff, classId, month, year, classes]);

  const updateMobileNotifications = async (enabled) => {
    setSavingSetting(true);
    try {
      const response = await notify.promise(
        API.put("/attendance/settings/notifications", { mobileNotificationsEnabled: enabled }),
        {
          loading: "Updating mobile alerts...",
          success: enabled ? "Mobile absence alerts enabled" : "Mobile absence alerts disabled",
          error: (requestError) => requestError.response?.data?.message || "Unable to update mobile notifications",
        },
      );
      setMobileEnabled(Boolean(response.data.data?.mobileNotificationsEnabled));
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to update mobile notifications");
    } finally {
      setSavingSetting(false);
    }
  };
  const exportRows = () => {
    if (!rows.length) return notify.error("There is no attendance data to export");
    exportToExcel(rows.map((row) => ({
      Date: row.date,
      Student: row.name || row.studentName || "",
      "Roll number": row.rollNumber || "",
      Class: row.class ? `${row.class.className} - ${row.class.section}` : "",
      Subject: row.subject || "",
      Status: row.status,
    })), `Attendance_${period}`);
  };

  const pageTitle = isStaff ? "Attendance reports" : "My attendance";
  const visibleRows = isStaff && !classId ? [] : rows;
  const visibleSummary = isStaff && !classId ? null : summary;

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title={pageTitle}
        subtitle="Review attendance history and monthly totals."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, pageTitle]}
        actions={<div className="flex flex-wrap gap-2">
          {isStaff && canEditAttendance && <Link to="/attendance"><Button>Take attendance</Button></Link>}
          <Can module="attendance_reports" action="export">
            <Button variant="outline" onClick={exportRows} disabled={loading || !visibleRows.length}>Export Excel</Button>
          </Can>
        </div>}
      />

      <Card className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-[1fr_180px_auto]">
        {isStaff && (
          <Select label="Class" value={classId} onChange={(event) => setClassId(event.target.value)} disabled={classesLoading}>
            <option value="">{classesLoading ? "Loading assigned classes..." : "Select a class"}</option>
            {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} - {schoolClass.section}{schoolClass.isClassTeacher ? " · Class teacher" : ""}</option>)}
          </Select>
        )}
        <Input label="Month" type="month" value={period} onChange={(event) => setPeriod(event.target.value)} />
        {user?.role === "admin" && canEditAttendance && (
          <label className="flex items-end pb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
            <input type="checkbox" checked={mobileEnabled} disabled={savingSetting} onChange={(event) => updateMobileNotifications(event.target.checked)} className="mr-2 h-4 w-4 accent-primary-600" />
            Mobile absence alerts
          </label>
        )}
      </Card>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-950 dark:bg-red-950/30 dark:text-red-300">{error}</div>}

      {visibleSummary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[["Attendance entries", visibleSummary.total], ["Present", visibleSummary.present], ["Absent", visibleSummary.absent], ["Attendance rate", `${visibleSummary.percentage}%`]].map(([label, value]) => (
            <Card key={label} className="p-5"><p className="text-sm text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold text-slate-950 dark:text-white">{value}</p></Card>
          ))}
        </div>
      )}

      <Card className="overflow-hidden">
        {loading ? <TableSkeleton rows={7} columns={isStaff ? 5 : 4} /> : (
          <Table className="min-w-[680px]">
            <TableHead><TableRow><TableCell header>Date</TableCell>{isStaff && <TableCell header>Student</TableCell>}{isStaff && <TableCell header>Roll no.</TableCell>}{isStaff && <TableCell header>Subject</TableCell>}{!isStaff && <TableCell header>Subject</TableCell>}<TableCell header>Status</TableCell></TableRow></TableHead>
            <TableBody>
              {visibleRows.length ? visibleRows.map((row) => (
                <TableRow key={`${row.date}-${row.studentId || row.name || row.studentName}-${row.subject}-${row.status}`}>
                  <TableCell>{displayDate(row.date)}</TableCell>
                  {isStaff && <TableCell>{row.name}</TableCell>}
                  {isStaff && <TableCell>{row.rollNumber}</TableCell>}
                  {isStaff && <TableCell>{row.subject}</TableCell>}
                  {!isStaff && <TableCell>{row.subject}</TableCell>}
                  <TableCell><Badge variant={row.status === "present" ? "success" : "danger"}>{row.status}</Badge></TableCell>
                </TableRow>
              )) : (
                <TableRow><TableCell colSpan={isStaff ? 5 : 3} className="py-10 text-center"><EmptyState title={isStaff && !classId ? "Select a class" : "No attendance records"} description={isStaff && !classId ? "Choose a class to view its report." : "No attendance records for this month."} /></TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </Card>
    </section>
  );
}
