import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FaArrowRight, FaDownload, FaFilter } from "react-icons/fa";
import API from "../services/api";
import { exportToExcel } from "../utils/exportExcel";
import Card from "../components/UI/Card";
import Button from "../components/UI/Button";
import Input from "../components/UI/Input";
import Select from "../components/UI/Select";
import Badge from "../components/UI/Badge";
import EmptyState from "../components/UI/EmptyState";
import { Table, TableHead, TableBody, TableRow, TableCell, TableSkeleton } from "../components/UI";
import PageHeader from "../components/UI/PageHeader";
import { notify } from "../utils/toast.jsx";
import Can from "../components/Can";

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const monthStart = () => `${today().slice(0, 7)}-01`;
const displayDate = (date) => new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export default function ReportPage() {
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [fromDate, setFromDate] = useState(monthStart);
  const [toDate, setToDate] = useState(today);
  const [status, setStatus] = useState("");
  const [report, setReport] = useState(null);
  const [classesLoading, setClassesLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState("");

  const selectedClass = classes.find((item) => item._id === classId);
  const subjects = selectedClass?.subjects || [];
  const detailRows = useMemo(() => (report?.data || []).flatMap((attendance) => attendance.records.map((record) => ({
    attendanceId: attendance._id,
    date: attendance.date,
    subject: attendance.subjectId?.name || "Subject",
    studentId: record.studentId?._id || record.studentId,
    student: record.studentName || "Student",
    rollNumber: record.studentId?.rollNumber || "",
    status: record.status,
  }))), [report]);

  useEffect(() => {
    let active = true;
    API.get("/attendance/classes")
      .then((response) => { if (active) setClasses(response.data.data || []); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message || "Unable to load report classes."); })
      .finally(() => { if (active) setClassesLoading(false); });
    return () => { active = false; };
  }, []);

  const runReport = async (event) => {
    event.preventDefault();
    if (!classId) return notify.error("Select a class to generate the report");
    if (!fromDate || !toDate || fromDate > toDate) return notify.error("Select a valid start and end date");
    setReportLoading(true); setError("");
    try {
      const response = await API.get("/attendance/report", {
        params: { classId, fromDate, toDate, ...(subjectId ? { subjectId } : {}), ...(status ? { status } : {}) },
      });
      setReport(response.data);
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to generate the attendance report.";
      setError(message); notify.error(message); setReport(null);
    } finally {
      setReportLoading(false);
    }
  };

  const resetFilters = () => {
    setClassId(""); setSubjectId(""); setFromDate(monthStart()); setToDate(today()); setStatus(""); setReport(null); setError("");
  };

  const exportReport = () => {
    if (!detailRows.length) return notify.error("There is no attendance data to export");
    const classLabel = selectedClass ? `${selectedClass.className}_${selectedClass.section}` : "Class";
    exportToExcel(detailRows.map((row) => ({
      Date: row.date, Class: classLabel, Subject: row.subject, Student: row.student, "Roll number": row.rollNumber, Status: row.status,
    })), `Attendance_Report_${classLabel}_${fromDate}_${toDate}`);
  };

  const summary = report?.summary;

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Attendance reports"
        subtitle="Filter attendance by class, date range, subject, and status."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Attendance reports"]}
        actions={<div className="flex flex-wrap gap-2">
          <Can module="attendance" action="edit"><Link to="/attendance"><Button variant="outline">Take attendance <FaArrowRight /></Button></Link></Can>
          <Can module="attendance_reports" action="export">
            <Button onClick={exportReport} disabled={reportLoading || !detailRows.length}><FaDownload /> Export Excel</Button>
          </Can>
        </div>}
      />

      <Card as="form" onSubmit={runReport} className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Select label="Class" value={classId} disabled={classesLoading} onChange={(event) => { setClassId(event.target.value); setSubjectId(""); }}>
          <option value="">{classesLoading ? "Loading classes..." : "Select a class"}</option>
          {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} - {schoolClass.section}</option>)}
        </Select>
        <Input label="From" type="date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} />
        <Input label="To" type="date" value={toDate} min={fromDate || undefined} max={today()} onChange={(event) => setToDate(event.target.value)} />
        <Select label="Subject" value={subjectId} onChange={(event) => setSubjectId(event.target.value)} disabled={!classId}>
          <option value="">All subjects</option>{subjects.map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
        </Select>
        <Select label="Status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">All statuses</option><option value="present">Present</option><option value="absent">Absent</option>
        </Select>
        <div className="flex items-end gap-2">
          <Button type="submit" disabled={classesLoading || reportLoading || !classId} loading={reportLoading}><FaFilter /> Generate</Button>
          <Button type="button" variant="ghost" onClick={resetFilters}>Reset</Button>
        </div>
      </Card>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-950 dark:bg-red-950/30 dark:text-red-300">{error}</div>}

      {report && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {[["Attendance sessions", summary.sessions], ["Attendance entries", summary.total], ["Present", summary.present], ["Absent", summary.absent], ["Attendance rate", `${summary.percentage}%`]].map(([label, value]) => (
              <Card key={label} className="p-5"><p className="text-sm text-slate-500">{label}</p><p className="mt-1 text-xl font-bold text-slate-950 dark:text-white">{value}</p></Card>
            ))}
          </div>

          <Card className="overflow-hidden">
            <header className="border-b border-slate-100 px-5 py-4 dark:border-slate-800"><h2 className="font-bold text-slate-950 dark:text-white">Student summary</h2><p className="mt-1 text-sm text-slate-500">Attendance totals for students in the selected class.</p></header>
            <Table className="min-w-[700px]">
              <TableHead><TableRow><TableCell header>Student</TableCell><TableCell header>Roll number</TableCell><TableCell header>Sessions</TableCell><TableCell header>Present</TableCell><TableCell header>Absent</TableCell><TableCell header>Attendance rate</TableCell></TableRow></TableHead>
              <TableBody>
                {report.students?.length ? report.students.map((student) => (
                  <TableRow key={student.studentId}><TableCell>{student.studentName}</TableCell><TableCell>{student.rollNumber || "—"}</TableCell><TableCell>{student.total}</TableCell><TableCell><Badge variant="success">{student.present}</Badge></TableCell><TableCell><Badge variant="danger">{student.absent}</Badge></TableCell><TableCell>{student.percentage}%</TableCell></TableRow>
                )) : (
                  <TableRow><TableCell colSpan={6} className="py-10"><EmptyState title="No students listed" /></TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </Card>

          <Card className="overflow-hidden">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div><h2 className="font-bold text-slate-950 dark:text-white">Attendance details</h2><p className="mt-1 text-sm text-slate-500">{detailRows.length.toLocaleString()} matching entries</p></div>
              <Can module="attendance_reports" action="export">
                <Button variant="outline" size="sm" onClick={exportReport} disabled={!detailRows.length}><FaDownload /> Export details</Button>
              </Can>
            </header>
            {reportLoading ? <TableSkeleton rows={6} columns={5} /> : (
              <Table className="min-w-[720px]">
                <TableHead><TableRow><TableCell header>Date</TableCell><TableCell header>Student</TableCell><TableCell header>Roll number</TableCell><TableCell header>Subject</TableCell><TableCell header>Status</TableCell></TableRow></TableHead>
                <TableBody>
                  {detailRows.length ? detailRows.map((row) => (
                    <TableRow key={`${row.attendanceId}-${row.studentId}-${row.status}`}><TableCell>{displayDate(row.date)}</TableCell><TableCell>{row.student}</TableCell><TableCell>{row.rollNumber || "—"}</TableCell><TableCell>{row.subject}</TableCell><TableCell><Badge variant={row.status === "present" ? "success" : "danger"}>{row.status}</Badge></TableCell></TableRow>
                  )) : (
                    <TableRow><TableCell colSpan={5} className="py-10"><EmptyState title="No matching records" /></TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            )}
          </Card>
        </>
      )}
    </section>
  );
}
