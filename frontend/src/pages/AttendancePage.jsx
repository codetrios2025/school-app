import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { FaCalendarAlt, FaCheck, FaClipboardCheck, FaSearch, FaUsers } from "react-icons/fa";
import API from "../services/api";
import Card from "../components/UI/Card";
import Button from "../components/UI/Button";
import Input from "../components/UI/Input";
import Select from "../components/UI/Select";
import Badge from "../components/UI/Badge";
import EmptyState from "../components/UI/EmptyState";
import PageHeader from "../components/UI/PageHeader";
import { notify } from "../utils/toast.jsx";
import { Table, TableHead, TableBody, TableRow, TableCell, TableSkeleton } from "../components/UI";
import { usePermission } from "../features/auth/permissions";

const today = () => {
  const date = new Date();
  const localOffset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - localOffset).toISOString().slice(0, 10);
};

export default function AttendancePage() {
  const user = useSelector((state) => state.auth.user);
  const selectedYearId = useSelector((state) => state.academicYear.selectedYearId);
  const selectedYear = useSelector((state) => state.academicYear.years.find((year) => year._id === selectedYearId));
  const yearReadOnly = selectedYear?.status === "closed";
  const canCreateAttendance = usePermission("attendance", "create");
  const canEditAttendance = usePermission("attendance", "edit");
  const canViewReports = usePermission("attendance_reports", "view");
  const [availableClasses, setAvailableClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [date, setDate] = useState(today);
  const [records, setRecords] = useState([]);
  const [savedRecords, setSavedRecords] = useState([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(false);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [dayOff, setDayOff] = useState(null);
  const [dayOffError, setDayOffError] = useState("");
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");

  const fetchStudents = async (cid, sid, attendanceDate, isCurrent) => {
    if (!cid || !sid) {
      setStudents([]); setRecords([]); setSavedRecords([]); setSelected([]); return;
    }
    setStudents([]); setRecords([]); setSavedRecords([]); setSelected([]); setStudentsLoading(true);
    try {
      const res = await API.get(`/attendance/students/${cid}`);
      if (!isCurrent()) return;
      const studentList = res.data.data;
      setStudents(studentList);
      const attendanceRes = await API.get("/attendance/by-date", { params: { classId: cid, subjectId: sid, date: attendanceDate } });
      if (!isCurrent()) return;
      const saved = attendanceRes.data.data;
      const initial = studentList.map((student) => {
        const found = saved?.records.find((record) => record.studentId.toString() === student._id.toString());
        return { studentId: student._id, status: found ? found.status : "present" };
      });
      setRecords(initial);
      setSavedRecords(saved ? initial : []);
      setSelected([]);
    } catch (error) {
      if (!isCurrent()) return;
      notify.error(error.response?.data?.message || "Failed to load students and saved attendance");
    } finally {
      if (isCurrent()) setStudentsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!["admin", "teacher"].includes(user?.role)) return undefined;
    API.get("/attendance/classes")
      .then((response) => {
        if (!active) return;
        const classes = response.data.data || [];
        setAvailableClasses(classes);
        if (user?.role === "teacher") {
          const classTeacherClasses = classes.filter((schoolClass) => schoolClass.isClassTeacher);
          setClassId(classTeacherClasses.length === 1 ? classTeacherClasses[0]._id : "");
        }
      })
      .catch((error) => { if (active) notify.error(error.response?.data?.message || "Failed to load your assigned classes"); });
    return () => { active = false; };
  }, [user?.role, selectedYearId]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      if (classId && subjectId && date) fetchStudents(classId, subjectId, date, () => active);
      else {
        setStudents([]); setRecords([]); setSavedRecords([]); setSelected([]); setStudentsLoading(false);
      }
    });
    return () => { active = false; };
  }, [classId, subjectId, date]);

  useEffect(() => {
    let active = true;
    setDayOff(null);
    setDayOffError("");
    setOverrideReason("");
    if (!classId || !date) {
      setAvailabilityLoading(false);
      return undefined;
    }
    setAvailabilityLoading(true);
    API.get("/events/availability", { params: { classId, date } })
      .then((response) => {
        if (active) setDayOff(response.data.data || null);
      })
      .catch((error) => {
        if (active) setDayOffError(error.response?.data?.message || "Unable to check holiday availability.");
      })
      .finally(() => {
        if (active) setAvailabilityLoading(false);
      });
    return () => { active = false; };
  }, [classId, date]);

  const updateStatus = (index, value) => {
    const updated = [...records];
    updated[index].status = value;
    setRecords(updated);
  };
  const toggleSelect = (id) => setSelected((prev) => prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]);
  const toggleSelectAll = () => setSelected(selected.length === students.length ? [] : students.map((student) => student._id));
  const markSelected = (status) => {
    setRecords(records.map((record) => selected.includes(record.studentId) ? { ...record, status } : record));
    notify.success(`${selected.length} student${selected.length === 1 ? "" : "s"} marked ${status}. Save to apply.`);
  };
  const handleSubmit = async () => {
    if (yearReadOnly) {
      notify.warning("This academic year is closed and read-only");
      return;
    }
    if (loading) return;
    setLoading(true);
    if (!classId || !subjectId) {
      setLoading(false);
      return notify.error("Select class and subject");
    }
    try {
      await notify.promise(
        API.post("/attendance", { classId, subjectId, date, records, overrideReason }),
        {
          loading: "Saving attendance...",
          success: (result) => result.data.notifications?.failed
            ? "Attendance saved, but some parent notifications could not be sent"
            : "Attendance saved successfully",
          error: (requestError) => requestError.response?.data?.message || "Unable to save attendance",
        },
      );
      setSavedRecords(records);
      setSelected([]);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to save attendance");
    } finally {
      setLoading(false);
    }
  };

  const selectedClass = availableClasses.find((schoolClass) => schoolClass._id === classId);
  const canSaveAttendance = canCreateAttendance && canEditAttendance && !yearReadOnly &&
    (user?.role !== "teacher" || selectedClass?.isClassTeacher === true);
  const subjectOptions = selectedClass?.subjects || [];
  const presentCount = records.filter((record) => record.status === "present").length;
  const absentCount = records.filter((record) => record.status === "absent").length;
  const filteredStudents = students.map((student, index) => ({ student, index })).filter(({ student }) => {
    const query = search.trim().toLowerCase();
    return !query || student.userId?.name?.toLowerCase().includes(query) || student.rollNumber?.toLowerCase().includes(query) || student.admissionNo?.toLowerCase().includes(query);
  });
  const attendanceChanged = JSON.stringify(records) !== JSON.stringify(savedRecords);
  const canOverrideDayOff = ["Org Admin", "Admin", "Branch Admin", "Principal"].includes(user?.roleName) ||
    (user?.role === "admin" && !user?.roleName);
  const dayOffBlocked = Boolean(dayOff && (!canOverrideDayOff || !overrideReason.trim()));
  const attendanceCanBeSaved = canSaveAttendance && !availabilityLoading && !dayOffError && !dayOffBlocked;
  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Attendance"
        subtitle="Choose a class and subject, mark each student, then save the register."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Attendance"]}
        actions={(canViewReports || yearReadOnly) && (
          <div className="flex flex-wrap items-center gap-2">
            {yearReadOnly && <Badge variant="neutral">Academic year closed · Read only</Badge>}
            {canViewReports && <Link to="/attendance-history"><Button variant="outline">View attendance reports</Button></Link>}
          </div>
        )}
      />

      <Card className="p-5 sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300"><FaCalendarAlt /></span>
          <div><h2 className="font-bold text-slate-950 dark:text-white">Attendance register</h2><p className="text-sm text-slate-500">{date ? new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : "Select a date"}</p></div>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <Select label="Class" value={classId} disabled={yearReadOnly} onChange={(event) => {
            const value = event.target.value;
            setClassId(value);
            const nextClass = availableClasses.find((schoolClass) => schoolClass._id === value);
            setSubjectId(nextClass?.subjects?.[0]?._id || "");
          }}>
            <option value="">Select class</option>
            {availableClasses.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} · Section {schoolClass.section}</option>)}
          </Select>
          <Select label="Subject" value={subjectId} onChange={(event) => setSubjectId(event.target.value)} disabled={!classId || yearReadOnly}>
            <option value="">Select subject</option>
            {subjectOptions.map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
          </Select>
          <Input label="Attendance date" type="date" value={date} max={today()} disabled={yearReadOnly} onChange={(event) => setDate(event.target.value)} />
        </div>
      </Card>

      {!classId ? (
        <Card><EmptyState icon={<FaUsers />} title="Select a class to get started" description={availableClasses.length === 0 ? "No classes are assigned to your account. Ask your administrator to assign a teaching subject or class-teacher role." : "Your assigned classes and subjects will appear in the register above."} /></Card>
      ) : (
        <>
          {dayOffError && <Card><p role="alert" className="p-4 text-sm text-danger">{dayOffError}</p></Card>}
          {dayOff && (
            <Card className="border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
              <p className="font-semibold text-amber-950 dark:text-amber-100">
                {dayOff.isHoliday ? "Holiday" : "Weekly off"}: {dayOff.title}
              </p>
              <p className="mt-1 text-sm text-amber-900 dark:text-amber-200">
                {canOverrideDayOff ? "Attendance is blocked unless an administrator records an override reason." : "Attendance cannot be marked on this date."}
              </p>
              {canOverrideDayOff && (
                <Input
                  label="Override reason"
                  value={overrideReason}
                  maxLength={500}
                  required
                  onChange={(event) => setOverrideReason(event.target.value)}
                  className="mt-3"
                />
              )}
            </Card>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { label: "Students in class", value: students.length, icon: <FaUsers />, tone: "bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300" },
              { label: "Marked present", value: presentCount, icon: <FaCheck />, tone: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300" },
              { label: "Marked absent", value: absentCount, icon: <FaClipboardCheck />, tone: "bg-rose-50 text-rose-600 dark:bg-rose-950 dark:text-rose-300" },
            ].map((item) => (
              <Card key={item.label} className="flex items-center gap-3 p-4">
                <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${item.tone}`}>{item.icon}</span>
                <div><p className="text-sm text-slate-500">{item.label}</p><p className="text-xl font-bold text-slate-950 dark:text-white">{item.value}</p></div>
              </Card>
            ))}
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <div className="flex flex-wrap gap-2">
                {attendanceCanBeSaved && (
                  <>
                    <Button variant="outline" size="sm" disabled={loading || studentsLoading || !selected.length} onClick={() => markSelected("present")}><FaCheck /> Mark present</Button>
                    <Button variant="danger" size="sm" disabled={loading || studentsLoading || !selected.length} onClick={() => markSelected("absent")}>Mark absent</Button>
                  </>
                )}
              </div>
              <div className="relative w-full sm:w-72">
                <FaSearch className="absolute left-3 top-1/2 z-10 -translate-y-1/2 text-slate-400" />
                <Input name="attendance-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or roll number" className="pl-9" />
              </div>
            </div>

            {studentsLoading ? (
              <TableSkeleton rows={6} columns={4} />
            ) : filteredStudents.length ? (
              <Table className="min-w-[620px]">
                <TableHead>
                  <TableRow>
                    <TableCell header><input type="checkbox" disabled={!attendanceCanBeSaved || loading || studentsLoading} checked={selected.length === students.length && students.length > 0} onChange={toggleSelectAll} aria-label="Select all students" /></TableCell>
                    <TableCell header>Roll no.</TableCell><TableCell header>Student</TableCell><TableCell header className="text-right">Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filteredStudents.map(({ student, index }) => (
                    <TableRow key={student._id}>
                      <TableCell><input type="checkbox" disabled={!attendanceCanBeSaved || loading || studentsLoading} checked={selected.includes(student._id)} onChange={() => toggleSelect(student._id)} aria-label={`Select ${student.userId?.name || "student"}`} /></TableCell>
                      <TableCell>{student.rollNumber || "—"}</TableCell>
                      <TableCell><p className="font-semibold text-slate-900 dark:text-white">{student.userId?.name || "Student"}</p>{student.admissionNo && <p className="mt-0.5 text-xs text-slate-500">ID {student.admissionNo}</p>}</TableCell>
                      <TableCell className="text-right">
                        <Select name={`status-${student._id}`} aria-label={`Attendance status for ${student.userId?.name || "student"}`} value={records[index]?.status || "present"} disabled={!attendanceCanBeSaved || loading || studentsLoading} onChange={(event) => updateStatus(index, event.target.value)} className="ml-auto w-32">
                          <option value="present">Present</option><option value="absent">Absent</option>
                        </Select>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <EmptyState title={search ? "No students match" : "No students in this class"} description={search ? "Try another name or roll number." : "Add students to this class to begin."} />
            )}

            <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
              <p className="text-sm text-slate-500">{attendanceChanged ? "You have unsaved attendance changes." : "All changes are saved."}</p>
              {canSaveAttendance && <Button disabled={loading || studentsLoading || availabilityLoading || !students.length || !attendanceChanged || dayOffBlocked || Boolean(dayOffError)} loading={loading} onClick={handleSubmit}><FaCheck /> {loading ? "Saving register..." : "Save attendance"}</Button>}
            </footer>
          </Card>
        </>
      )}
    </section>
  );
}
