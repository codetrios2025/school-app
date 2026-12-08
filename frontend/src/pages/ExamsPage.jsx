import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { FiAward, FiDownload, FiPlus, FiUsers } from "react-icons/fi";
import API from "../services/api";
import PageHeader from "../components/UI/PageHeader";
import StatCard from "../components/UI/StatCard";
import Card from "../components/UI/Card";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import FormDialog from "../components/UI/FormDialog";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import ViewDialog from "../components/UI/ViewDialog";
import Input from "../components/UI/Input";
import { EntityNameInput } from "../components/UI/ValidatedInputs";
import Select from "../components/UI/Select";
import Tabs from "../components/UI/Tabs";
import StatusBadge from "../components/UI/StatusBadge";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import IconButton from "../components/UI/IconButton";
import { DateCell, PersonCell } from "../components/UI/tableTemplates";
import { usePermission } from "../features/auth/permissions";
import { notify } from "../utils/toast.jsx";
import ExamMarksReadiness from "../components/ExamMarksReadiness";
import { requestExamSchedule } from "../utils/examScheduleRequest";
import { downloadReportCardsPdf } from "../utils/reportCardPdf";
import CalendarDateWarning from "../components/CalendarDateWarning";
import RecordAuditHistory from "../components/RecordAuditHistory";

const emptyExam = () => ({ name: "", examTypeId: "", classId: "", startDate: "", endDate: "", status: "draft" });
const emptySchedule = () => ({ subjectId: "", date: "", startTime: "", endTime: "", maxMarks: 100, passMarks: 33 });
const emptyType = () => ({ name: "", weightage: 0, order: 0, isActive: true });
const defaultRanges = [
  { grade: "A1", minPercentage: 91, maxPercentage: 100, gradePoint: 10 },
  { grade: "A2", minPercentage: 81, maxPercentage: 90, gradePoint: 9 },
  { grade: "B1", minPercentage: 71, maxPercentage: 80, gradePoint: 8 },
  { grade: "B2", minPercentage: 61, maxPercentage: 70, gradePoint: 7 },
  { grade: "C1", minPercentage: 51, maxPercentage: 60, gradePoint: 6 },
  { grade: "C2", minPercentage: 41, maxPercentage: 50, gradePoint: 5 },
  { grade: "D", minPercentage: 33, maxPercentage: 40, gradePoint: 4 },
  { grade: "E", minPercentage: 0, maxPercentage: 32, gradePoint: 0 },
];

const shortDate = (value) => value ? new Date(value).toISOString().slice(0, 10) : "";
const className = (item) => item?.classId?.className
  ? `${item.classId.className} · ${item.classId.section}`
  : item?.className ? `${item.className} · ${item.section}` : "—";
const examStatusTone = (status) => ({
  published: "success",
  ongoing: "info",
  marks_entry: "warning",
  draft: "neutral",
}[status] || "neutral");

const downloadCsv = (rows, filename) => {
  const columns = [
    ["rank", "Rank"],
    ["name", "Student"],
    ["admissionNo", "Admission no."],
    ["total", "Total"],
    ["maxTotal", "Maximum"],
    ["percentage", "Percentage"],
    ["weightedTotal", "Weighted total"],
    ["grade", "Grade"],
    ["isPassed", "Result"],
  ];
  const quote = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const content = [
    columns.map(([, label]) => quote(label)).join(","),
    ...rows.map((row) => columns.map(([field]) => quote(
      field === "isPassed" ? row[field] ? "Pass" : "Fail" : row[field],
    )).join(",")),
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}.csv`;
  link.click();
  URL.revokeObjectURL(url);
};

export default function ExamsPage() {
  const user = useSelector((state) => state.auth.user);
  const selectedYearId = useSelector((state) => state.academicYear.selectedYearId);
  const selectedYear = useSelector((state) => state.academicYear.years.find((year) => year._id === selectedYearId));
  const canCreate = usePermission("exams", "create");
  const canEdit = usePermission("exams", "edit");
  const canDelete = usePermission("exams", "delete");
  const canExportResults = usePermission("results", "export");
  const canViewResults = usePermission("results", "view");
  const canViewAudit = usePermission("audit_log", "view");
  const readOnly = selectedYear?.status === "closed";
  const selfService = ["student", "parent"].includes(user?.role);
  const [activeTab, setActiveTab] = useState("exams");
  const [exams, setExams] = useState([]);
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [gradingSchemes, setGradingSchemes] = useState([]);
  const [examTypes, setExamTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [examDialog, setExamDialog] = useState(false);
  const [editingExam, setEditingExam] = useState(null);
  const [examForm, setExamForm] = useState(emptyExam);
  const [saving, setSaving] = useState(false);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedResultExamId, setSelectedResultExamId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [schedule, setSchedule] = useState([]);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const [scheduleDialog, setScheduleDialog] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(null);
  const [scheduleForm, setScheduleForm] = useState(emptySchedule);
  const [marks, setMarks] = useState([]);
  const [marksLoading, setMarksLoading] = useState(false);
  const [marksError, setMarksError] = useState("");
  const [marksSaving, setMarksSaving] = useState(false);
  const [classResults, setClassResults] = useState([]);
  const [resultSummary, setResultSummary] = useState(null);
  const [resultReadiness, setResultReadiness] = useState(null);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [resultsError, setResultsError] = useState("");
  const [personalReports, setPersonalReports] = useState([]);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportClassId, setReportClassId] = useState("");
  const [reportExamId, setReportExamId] = useState("");
  const [reportStudentId, setReportStudentId] = useState("");
  const [reportStudents, setReportStudents] = useState([]);
  const [reportStudentsLoading, setReportStudentsLoading] = useState(false);
  const [reportStudentsError, setReportStudentsError] = useState("");
  const [reportCardData, setReportCardData] = useState(null);
  const [reportCardDialog, setReportCardDialog] = useState(false);
  const [schemeDialog, setSchemeDialog] = useState(false);
  const [editingScheme, setEditingScheme] = useState(null);
  const [schemeForm, setSchemeForm] = useState({ name: "", passPercentage: 33, isDefault: false, ranges: defaultRanges });
  const [typeDialog, setTypeDialog] = useState(false);
  const [editingType, setEditingType] = useState(null);
  const [typeForm, setTypeForm] = useState(emptyType);
  const [confirmAction, setConfirmAction] = useState(null);
  const [reportBusy, setReportBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      API.get("/exams", { params: { page: 1, limit: 100 } }),
      API.get("/classes", { params: { page: 1, limit: 100 } }),
      API.get("/subjects", { params: { page: 1, limit: 100 } }),
      API.get("/exams/settings"),
    ])
      .then(([examResponse, classResponse, subjectResponse, settingsResponse]) => {
        if (!active) return;
        const nextExams = examResponse.data.data || [];
        setExams(nextExams);
        setClasses(classResponse.data.data || []);
        setSubjects(subjectResponse.data.data || []);
        setGradingSchemes(settingsResponse.data.data?.gradingSchemes || []);
        setExamTypes(settingsResponse.data.data?.examTypes || []);
        setSelectedExamId((current) => current && nextExams.some((exam) => exam._id === current) ? current : "");
        setSelectedResultExamId((current) => current && nextExams.some((exam) => exam._id === current) ? current : "");
        setPageError("");
      })
      .catch((error) => {
        if (active) setPageError(error.response?.data?.message || "Unable to load exam data");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [refresh, selectedYearId]);

  useEffect(() => {
    if (!selectedExamId) {
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    requestExamSchedule(API, selectedExamId, 15000, controller.signal)
      .then((response) => {
        if (!active) return;
        const entries = response.data.data || [];
        setSchedule(entries);
        setMarksLoading(Boolean(entries.length));
        setSelectedSubjectId((current) => current && entries.some((item) => item.subjectId?._id === current)
          ? current
          : entries[0]?.subjectId?._id || "");
        setScheduleError("");
      })
      .catch((error) => {
        if (active) {
          setSchedule([]);
          setScheduleError(error.name === "TimeoutError"
            ? "Loading the schedule timed out. Retry to try again."
            : error.response?.data?.message || "Unable to load exam schedule");
        }
      })
      .finally(() => {
        if (active) setScheduleLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedExamId, refresh]);

  useEffect(() => {
    if (activeTab !== "marks" || !selectedExamId || !selectedSubjectId) {
      return undefined;
    }
    let active = true;
    API.get(`/exams/${selectedExamId}/marks`, { params: { subjectId: selectedSubjectId } })
      .then((response) => {
        if (active) {
          setMarks(response.data.data || []);
          setMarksError("");
        }
      })
      .catch((error) => {
        if (active) setMarksError(error.response?.data?.message || "Unable to load students for mark entry");
      })
      .finally(() => {
        if (active) setMarksLoading(false);
      });
    return () => { active = false; };
  }, [activeTab, selectedExamId, selectedSubjectId, refresh]);

  useEffect(() => {
    if (activeTab !== "results") return undefined;
    if (selfService) {
      let active = true;
      API.get("/results/my-report-cards")
        .then((response) => {
          if (active) setPersonalReports(response.data.data || []);
        })
        .catch((error) => {
          if (active) setResultsError(error.response?.data?.message || "Unable to load report cards");
        })
        .finally(() => {
          if (active) setReportLoading(false);
        });
      return () => { active = false; };
    }
    if (!selectedClassId || !selectedResultExamId) {
      return undefined;
    }
    let active = true;
    API.get("/results/class", { params: { classId: selectedClassId, examId: selectedResultExamId } })
      .then((response) => {
        if (!active) return;
        setClassResults(response.data.data || []);
        setResultSummary(response.data.summary || null);
        setResultReadiness(response.data.readiness || null);
        setResultsError("");
      })
      .catch((error) => {
        if (active) {
          setResultReadiness(null);
          setResultsError(error.response?.data?.message || "Unable to load class results");
        }
      })
      .finally(() => {
        if (active) setResultsLoading(false);
      });
    return () => { active = false; };
  }, [activeTab, selectedClassId, selectedResultExamId, selfService, refresh]);

  useEffect(() => {
    if (activeTab !== "reportCards" || !reportClassId) return undefined;
    let active = true;
    API.get("/students", { params: { classId: reportClassId, status: "active", page: 1, limit: 100 } })
      .then((response) => {
        if (!active) return;
        setReportStudents(response.data.data || []);
        setReportStudentsError("");
        setReportStudentId("");
      })
      .catch((error) => {
        if (active) setReportStudentsError(error.response?.data?.message || "Unable to load enrolled students");
      })
      .finally(() => {
        if (active) setReportStudentsLoading(false);
      });
    return () => { active = false; };
  }, [activeTab, reportClassId, selectedYearId, refresh]);

  const visibleTabs = useMemo(() => [
    { value: "exams", label: "Exams" },
    { value: "schedule", label: "Schedule" },
    ...(canEdit ? [{ value: "marks", label: "Marks Entry" }] : []),
    ...(canViewResults ? [{ value: "results", label: "Results" }] : []),
    ...(canViewResults && !selfService ? [{ value: "reportCards", label: "Report Cards" }] : []),
    ...(canViewAudit ? [{ value: "history", label: "History" }] : []),
    ...(canCreate ? [{ value: "settings", label: "Settings" }] : []),
  ], [canCreate, canEdit, canViewAudit, canViewResults, selfService]);

  const activeTabForRender = visibleTabs.some((tab) => tab.value === activeTab) ? activeTab : "exams";

  const publishedExams = useMemo(() => exams.filter((exam) => exam.status === "published"), [exams]);
  const resultExams = useMemo(() => exams.filter((exam) =>
    ["marks_entry", "published"].includes(exam.status) &&
    (!selectedClassId || exam.classId?._id === selectedClassId),
  ), [exams, selectedClassId]);
  const selectedResultExam = exams.find((exam) => exam._id === selectedResultExamId);
  const activeWeightTotal = examTypes
    .filter((type) => type.isActive)
    .reduce((total, type) => total + Number(type.weightage || 0), 0);
  const reportCardExams = useMemo(() => publishedExams.filter((exam) =>
    !reportClassId || exam.classId?._id === reportClassId,
  ), [publishedExams, reportClassId]);
  const counts = useMemo(() => ({
    total: exams.length,
    upcoming: exams.filter((exam) => new Date(exam.startDate) > new Date() && exam.status !== "published").length,
    marks: exams.filter((exam) => exam.status === "marks_entry").length,
    published: exams.filter((exam) => exam.status === "published").length,
  }), [exams]);

  const refreshPage = () => {
    setLoading(true);
    setScheduleError("");
    setScheduleLoading(Boolean(selectedExamId));
    setMarksLoading(Boolean(activeTab === "marks" && selectedExamId && selectedSubjectId));
    setResultsLoading(Boolean(activeTab === "results" && !selfService && selectedClassId && selectedResultExamId));
    setReportLoading(Boolean(activeTab === "results" && selfService));
    setRefresh((value) => value + 1);
  };
  const changeTab = (tab) => {
    setActiveTab(tab);
    if (tab === "schedule") setScheduleLoading(Boolean(selectedExamId));
    if (tab === "marks") setMarksLoading(Boolean(selectedExamId && selectedSubjectId));
    if (tab === "results") {
      if (selfService) setReportLoading(true);
      else setResultsLoading(Boolean(selectedClassId && selectedResultExamId));
    }
    if (tab === "reportCards") setReportStudentsLoading(Boolean(reportClassId));
  };
  const selectExam = (examId) => {
    setSelectedExamId(examId);
    setSelectedSubjectId("");
    setSchedule([]);
    setScheduleError("");
    setMarks([]);
    setMarksError("");
    setScheduleLoading(Boolean(examId));
    setMarksLoading(false);
  };
  const selectResultExam = (examId) => {
    setSelectedResultExamId(examId);
    setResultsLoading(Boolean(examId && selectedClassId));
    setClassResults([]);
    setResultsError("");
    setResultReadiness(null);
    if (!examId) setResultSummary(null);
  };
  const runPromise = async (promise, messages, onSuccess = refreshPage) => {
    try {
      await notify.promise(promise, messages);
      onSuccess();
      return true;
    } catch {
      return false;
    }
  };

  const openExamDialog = (exam = null) => {
    setEditingExam(exam);
    setExamForm(exam ? {
      name: exam.name,
      examTypeId: exam.examTypeId?._id || "",
      classId: exam.classId?._id || "",
      startDate: shortDate(exam.startDate),
      endDate: shortDate(exam.endDate),
      status: exam.status,
    } : {
      ...emptyExam(),
      startDate: shortDate(selectedYear?.startDate),
      endDate: shortDate(selectedYear?.startDate),
    });
    setExamDialog(true);
  };
  const saveExam = async (event) => {
    event.preventDefault();
    setSaving(true);
    const success = await runPromise(
      editingExam ? API.put(`/exams/${editingExam._id}`, examForm) : API.post("/exams", examForm),
      {
        loading: editingExam ? "Saving exam..." : "Creating exam...",
        success: editingExam ? "Exam updated" : "Exam created",
        error: (error) => error.response?.data?.message || "Unable to save exam",
      },
    );
    if (success) setExamDialog(false);
    setSaving(false);
    return success;
  };
  const deleteExam = async (exam) => runPromise(
    API.delete(`/exams/${exam._id}`),
    { loading: "Deleting exam...", success: "Exam deleted", error: (error) => error.response?.data?.message || "Unable to delete exam" },
  );
  const changeExamState = (exam, action) => runPromise(
    API.patch(`/exams/${exam._id}/${action}`),
    {
      loading: action === "publish" ? "Publishing exam..." : action === "unlock" ? "Unlocking marks..." : "Unpublishing exam...",
      success: action === "publish" ? "Exam published and results calculated" : action === "unlock" ? "Marks entry unlocked" : "Exam unpublished",
      error: (error) => error.response?.data?.message || "Unable to change exam status",
    },
  );

  const openScheduleDialog = (item = null) => {
    setEditingSchedule(item);
    setScheduleForm(item ? {
      subjectId: item.subjectId?._id || "",
      date: shortDate(item.date),
      startTime: item.startTime || "",
      endTime: item.endTime || "",
      maxMarks: item.maxMarks,
      passMarks: item.passMarks,
    } : { ...emptySchedule(), date: shortDate(exams.find((exam) => exam._id === selectedExamId)?.startDate) });
    setScheduleDialog(true);
  };
  const saveSchedule = async (event) => {
    event.preventDefault();
    if (!selectedExamId) return false;
    setSaving(true);
    const success = await runPromise(
      editingSchedule
        ? API.put(`/exams/${selectedExamId}/schedule/${editingSchedule._id}`, scheduleForm)
        : API.post(`/exams/${selectedExamId}/schedule`, scheduleForm),
      {
        loading: "Saving schedule...",
        success: editingSchedule ? "Schedule updated" : "Subject added to schedule",
        error: (error) => error.response?.data?.message || "Unable to save schedule",
      },
    );
    if (success) setScheduleDialog(false);
    setSaving(false);
    return success;
  };
  const deleteSchedule = async (item) => runPromise(
    API.delete(`/exams/${selectedExamId}/schedule/${item._id}`),
    { loading: "Removing schedule entry...", success: "Schedule entry removed", error: (error) => error.response?.data?.message || "Unable to remove schedule entry" },
  );

  const markRows = marks.map((mark) => ({
    ...mark,
    entered: mark.isAbsent || (mark.marksObtained !== "" && mark.marksObtained !== null && mark.marksObtained !== undefined),
    error: mark.isAbsent
      ? ""
      : mark.marksObtained === "" || mark.marksObtained === null || mark.marksObtained === undefined
        ? "Enter marks or mark absent"
        : !Number.isFinite(Number(mark.marksObtained)) || Number(mark.marksObtained) < 0
          ? "Marks must be zero or greater"
          : Number(mark.marksObtained) > (schedule.find((item) => item.subjectId?._id === selectedSubjectId)?.maxMarks || 0)
            ? `Maximum is ${schedule.find((item) => item.subjectId?._id === selectedSubjectId)?.maxMarks}`
            : "",
  }));
  const enteredMarks = markRows.filter((item) => item.entered).length;
  const marksSchedule = schedule.find((item) => item.subjectId?._id === selectedSubjectId);
  const updateMark = (studentId, update) => setMarks((current) => current.map((item) => (
    item.studentId === studentId ? { ...item, ...update } : item
  )));
  const saveMarks = async () => {
    if (!selectedExamId || !selectedSubjectId || !marks.length || markRows.some((item) => item.error)) return;
    setMarksSaving(true);
    await runPromise(
      API.post(`/exams/${selectedExamId}/marks`, {
        subjectId: selectedSubjectId,
        entries: marks.map(({ studentId, marksObtained, isAbsent, remarks }) => ({ studentId, marksObtained, isAbsent, remarks })),
      }),
      { loading: "Saving marks...", success: "Marks saved", error: (error) => error.response?.data?.message || "Unable to save marks" },
      () => {
        setRefresh((value) => value + 1);
      },
    );
    setMarksSaving(false);
  };

  const openTypeDialog = (type = null) => {
    setEditingType(type);
    setTypeForm(type ? { name: type.name, weightage: type.weightage, order: type.order, isActive: type.isActive } : emptyType());
    setTypeDialog(true);
  };
  const saveType = async (event) => {
    event.preventDefault();
    setSaving(true);
    const success = await runPromise(
      editingType ? API.put(`/exams/types/${editingType._id}`, typeForm) : API.post("/exams/types", typeForm),
      { loading: "Saving exam type...", success: editingType ? "Exam type updated" : "Exam type created", error: (error) => error.response?.data?.message || "Unable to save exam type" },
      refreshPage,
    );
    if (success) setTypeDialog(false);
    setSaving(false);
    return success;
  };
  const openSchemeDialog = (scheme = null) => {
    setEditingScheme(scheme);
    setSchemeForm(scheme ? {
      name: scheme.name,
      passPercentage: scheme.passPercentage,
      isDefault: scheme.isDefault,
      ranges: scheme.ranges.map((range) => ({ ...range })),
    } : { name: "", passPercentage: 33, isDefault: gradingSchemes.length === 0, ranges: defaultRanges.map((range) => ({ ...range })) });
    setSchemeDialog(true);
  };
  const changeRange = (index, key, value) => setSchemeForm((current) => ({
    ...current,
    ranges: current.ranges.map((range, rangeIndex) => rangeIndex === index
      ? { ...range, [key]: key === "grade" ? value : Number(value) }
      : range),
  }));
  const saveScheme = async (event) => {
    event.preventDefault();
    setSaving(true);
    const success = await runPromise(
      editingScheme ? API.put(`/exams/grading-schemes/${editingScheme._id}`, schemeForm) : API.post("/exams/grading-schemes", schemeForm),
      { loading: "Saving grading scheme...", success: editingScheme ? "Grading scheme updated" : "Grading scheme created", error: (error) => error.response?.data?.message || "Unable to save grading scheme" },
    );
    if (success) setSchemeDialog(false);
    setSaving(false);
    return success;
  };

  const downloadStudentReport = async (studentId, examId) => {
    setReportBusy(true);
    try {
      const response = await API.get(`/results/student/${studentId}/report-card`, { params: { examId } });
      await downloadReportCardsPdf([response.data.data], "student-report-card");
      notify.success("Report card downloaded");
    } catch (error) {
      notify.error(error.response?.data?.message || error.message || "Unable to download report card");
    } finally {
      setReportBusy(false);
    }
  };
  const downloadClassReports = async (
    classId = selectedClassId,
    examId = selectedResultExamId,
  ) => {
    setReportBusy(true);
    try {
      const response = await API.get(`/results/class/${classId}/report-cards`, { params: { examId } });
      await downloadReportCardsPdf(response.data.data, `${className(exams.find((exam) => exam._id === examId))}-report-cards`);
      notify.success("Class report cards downloaded");
    } catch (error) {
      notify.error(error.response?.data?.message || error.message || "Unable to download class report cards");
    } finally {
      setReportBusy(false);
    }
  };
  const loadStudentReportCard = async () => {
    const response = await API.get(`/results/student/${reportStudentId}/report-card`, {
      params: { examId: reportExamId },
    });
    return response.data.data;
  };
  const viewStudentReportCard = async () => {
    setReportBusy(true);
    try {
      const card = await loadStudentReportCard();
      setReportCardData(card);
      setReportCardDialog(true);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to load report card");
    } finally {
      setReportBusy(false);
    }
  };
  const downloadSelectedReportCard = async () => {
    setReportBusy(true);
    try {
      const card = await loadStudentReportCard();
      await downloadReportCardsPdf([card], "student-report-card");
      notify.success("Report card downloaded");
    } catch (error) {
      notify.error(error.response?.data?.message || error.message || "Unable to download report card");
    } finally {
      setReportBusy(false);
    }
  };
  const calculateSelectedResults = () => runPromise(
    API.post(`/results/exams/${selectedResultExamId}/calculate`),
    {
      loading: "Calculating results...",
      success: "Results calculated. Review the class results before publishing.",
      error: (error) => error.response?.data?.message || "Unable to calculate results",
    },
    () => {
      setResultsLoading(true);
      setRefresh((value) => value + 1);
    },
  );

  const examColumns = [
    { field: "name", header: "Exam", sortable: true, style: { minWidth: "14rem" } },
    { field: "examTypeId.name", header: "Exam type", body: (row) => row.examTypeId?.name || "—", style: { minWidth: "10rem" } },
    { field: "classId.className", header: "Class", body: (row) => className(row), style: { minWidth: "10rem" } },
    { field: "startDate", header: "Start date", body: (row) => <DateCell value={row.startDate} />, style: { minWidth: "10rem" } },
    { field: "endDate", header: "End date", body: (row) => <DateCell value={row.endDate} />, style: { minWidth: "10rem" } },
    { field: "status", header: "Status", body: (row) => <StatusBadge tone={examStatusTone(row.status)}>{row.status.replace("_", " ")}</StatusBadge>, style: { minWidth: "10rem" } },
    {
      field: "nextStep",
      header: "Next step",
      body: (row) => row.status === "marks_entry"
        ? "Calculate results, then Publish"
        : row.status === "published"
          ? "Results published"
          : "Add schedule and enter marks",
      style: { minWidth: "14rem" },
    },
  ];
  const scheduleColumns = [
    { field: "subjectId.name", header: "Subject", body: (row) => row.subjectId?.name || "—", style: { minWidth: "14rem" } },
    { field: "date", header: "Date", body: (row) => <DateCell value={row.date} />, style: { minWidth: "10rem" } },
    { field: "startTime", header: "Time", body: (row) => [row.startTime, row.endTime].filter(Boolean).join(" – ") || "—", style: { minWidth: "10rem" } },
    { field: "maxMarks", header: "Maximum", style: { minWidth: "8rem" } },
    { field: "passMarks", header: "Pass marks", style: { minWidth: "8rem" } },
  ];
  const resultColumns = [
    { field: "rank", header: "Rank", sortable: true, style: { minWidth: "5rem" } },
    { field: "name", header: "Student", body: (row) => <PersonCell name={row.name} subtext={row.admissionNo} />, style: { minWidth: "15rem" } },
    { field: "total", header: "Total", body: (row) => <span className="tabular-nums">{row.total} / {row.maxTotal}</span>, style: { minWidth: "8rem" } },
    { field: "percentage", header: "Percentage", body: (row) => <span className="tabular-nums">{row.percentage}%</span>, style: { minWidth: "8rem" } },
    { field: "weightedTotal", header: "Weighted", body: (row) => <span className="tabular-nums">{row.weightedTotal == null ? "—" : `${row.weightedTotal}%`}</span>, style: { minWidth: "8rem" } },
    { field: "grade", header: "Grade", body: (row) => <StatusBadge tone={row.isPassed ? "success" : "danger"}>{row.grade}</StatusBadge>, style: { minWidth: "7rem" } },
    { field: "isPassed", header: "Result", body: (row) => <StatusBadge tone={row.isPassed ? "success" : "danger"}>{row.isPassed ? "Pass" : "Fail"}</StatusBadge>, style: { minWidth: "7rem" } },
    { field: "reportCard", header: "Report card", body: (row) => selectedResultExam?.status === "published" ? (
      <IconButton
        icon={<FiDownload aria-hidden="true" />}
        aria-label={`Download report card for ${row.name}`}
        disabled={reportBusy}
        onClick={() => downloadStudentReport(row.studentId, selectedResultExamId)}
      />
    ) : <span className="text-muted">Available after publishing</span>, style: { minWidth: "12rem" } },
  ];
  const scheduleActions = canCreate && !readOnly ? {
    edit: openScheduleDialog,
    delete: deleteSchedule,
    canEdit: () => canEdit,
    canDelete: () => canDelete,
    getLabel: (item) => item.subjectId?.name || "schedule entry",
  } : undefined;
  const selectedExam = exams.find((exam) => exam._id === selectedExamId);
  const marksReadOnly = readOnly || selectedExam?.status === "published";
  const needsSetup = !loading && !pageError &&
    (!gradingSchemes.length || !examTypes.length || !exams.length);
  const firstExam = exams[0];
  const setupSteps = [
    {
      title: "1. Create a grading scheme",
      complete: gradingSchemes.length > 0,
      description: "Define grade ranges before publishing results.",
      action: () => openSchemeDialog(),
      actionLabel: gradingSchemes.length ? "Manage schemes" : "Add grading scheme",
      disabled: !canCreate || readOnly,
    },
    {
      title: "2. Add exam types",
      complete: examTypes.length > 0,
      description: "Set up types such as Unit Test or Final.",
      action: () => openTypeDialog(),
      actionLabel: examTypes.length ? "Manage types" : "Add exam type",
      disabled: !canCreate || readOnly,
    },
    {
      title: "3. Create an exam",
      complete: exams.length > 0,
      description: "Choose an exam type, class, and dates.",
      action: () => openExamDialog(),
      actionLabel: exams.length ? "Create another" : "Create exam",
      disabled: !canCreate || readOnly,
    },
    {
      title: "4. Add the exam schedule",
      complete: schedule.length > 0,
      description: "Add subjects, dates, and marks limits.",
      action: () => {
        if (!selectedExamId && firstExam) selectExam(firstExam._id);
        changeTab("schedule");
      },
      actionLabel: "Open schedule",
      disabled: !firstExam || !canCreate || readOnly,
    },
    {
      title: "5. Enter marks",
      complete: selectedExam?.status === "marks_entry",
      description: "Enter marks for students after scheduling subjects.",
      action: () => changeTab("marks"),
      actionLabel: "Open marks entry",
      disabled: !selectedExamId || !schedule.length || !canEdit || readOnly,
    },
    {
      title: "6. Publish results",
      complete: exams.some((exam) => exam.status === "published"),
      description: "Publish after marks are complete and reviewed.",
      action: () => setConfirmAction({ exam: selectedExam, action: "publish" }),
      actionLabel: "Publish results",
      disabled: !selectedExam || selectedExam.status !== "marks_entry" || !canEdit || readOnly,
    },
  ];

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Exams & Results"
        subtitle="Schedule assessments, enter marks, and publish student results."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Exams"]}
        actions={selectedYear?.status === "closed" ? <StatusBadge tone="neutral">Read only</StatusBadge> : undefined}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total exams" value={counts.total} icon={<FiAward />} loading={loading} />
        <StatCard label="Upcoming exams" value={counts.upcoming} icon={<FiUsers />} loading={loading} />
        <StatCard label="Marks in progress" value={counts.marks} icon={<FiAward />} loading={loading} />
        <StatCard label="Published exams" value={counts.published} icon={<FiAward />} loading={loading} />
      </div>
      <Tabs tabs={visibleTabs} value={activeTabForRender} onChange={changeTab} />

      {needsSetup && activeTabForRender === "exams" && (
        <Card className="p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="font-semibold text-[var(--color-text)]">Exam setup checklist</h2>
            <p className="mt-1 text-sm text-muted">Follow these steps to schedule exams and publish results.</p>
          </div>
          <ol className="space-y-3">
            {setupSteps.map((step) => (
              <li key={step.title} className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-[var(--color-border)] p-3">
                <div>
                  <p className="text-sm font-semibold text-[var(--color-text)]">{step.title}{step.complete ? " · Done" : ""}</p>
                  <p className="mt-1 text-xs text-muted">{step.description}</p>
                </div>
                <SecondaryButton disabled={step.disabled} onClick={step.action}>{step.actionLabel}</SecondaryButton>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {activeTabForRender === "exams" && (
        <PremiumDataTable
          permissionModule="exams"
          columns={examColumns}
          data={exams}
          loading={loading}
          error={pageError}
          onRetry={refreshPage}
          title="Exam directory"
          subtitle="Exams are scoped to the selected academic year."
          searchPlaceholder="Search exams"
          globalFilterFields={["name", "status"]}
          onAdd={canCreate && !readOnly ? () => openExamDialog() : undefined}
          addLabel="Add exam"
          rowActions={{
            view: (exam) => {
              selectExam(exam._id);
              setActiveTab("schedule");
            },
            edit: canCreate && !readOnly ? openExamDialog : undefined,
            delete: canDelete && !readOnly ? deleteExam : undefined,
            canEdit: (exam) => exam.status !== "published",
            canDelete: (exam) => exam.status !== "published",
            getLabel: (exam) => exam.name,
            moreActions: (exam) => !canEdit || readOnly ? [] : exam.status === "published"
              ? [
                  { label: "Unpublish", onSelect: () => setConfirmAction({ exam, action: "unpublish" }) },
                  { label: "Unlock marks", onSelect: () => setConfirmAction({ exam, action: "unlock" }) },
                ]
              : [{ label: "Publish", onSelect: () => setConfirmAction({ exam, action: "publish" }) }],
          }}
          emptyTitle="No exams yet"
          emptyMessage="Create an exam and add its scheduled subjects to begin."
        />
      )}

      {activeTabForRender === "schedule" && (
        <PremiumDataTable
          permissionModule="exams"
          columns={scheduleColumns}
          data={selectedExam ? schedule : []}
          loading={Boolean(selectedExamId) && (scheduleLoading || loading)}
          error={selectedExam ? scheduleError : ""}
          onRetry={refreshPage}
          title="Exam schedule"
          subtitle={selectedExam ? `${selectedExam.name} · ${className(selectedExam)}` : "Select an exam to manage its subjects and times."}
          searchPlaceholder="Search subjects"
          globalFilterFields={["subjectId.name"]}
          filters={
            <Select aria-label="Select exam" value={selectedExamId} onChange={(event) => selectExam(event.target.value)} className="min-w-[180px]">
              <option value="">Select exam</option>
              {exams.map((exam) => <option key={exam._id} value={exam._id}>{exam.name} · {className(exam)}</option>)}
            </Select>
          }
          onAdd={canCreate && !readOnly && selectedExam ? () => openScheduleDialog() : undefined}
          addLabel="Add subject"
          rowActions={scheduleActions}
          emptyTitle={selectedExam ? "No scheduled subjects" : "Select an exam"}
          emptyMessage={selectedExam ? "Add the subjects and dates for this exam." : "Choose an exam above to view or manage its schedule."}
        />
      )}

      {activeTabForRender === "history" && (
        <div className="space-y-4">
          <Select label="Exam" value={selectedExamId} onChange={(event) => selectExam(event.target.value)}>
            <option value="">Select an exam</option>
            {exams.map((exam) => <option key={exam._id} value={exam._id}>{exam.name} · {className(exam)}</option>)}
          </Select>
          {selectedExamId && <RecordAuditHistory entityType="Exam" entityId={selectedExamId} />}
        </div>
      )}

      {activeTabForRender === "marks" && (
        <div className="space-y-4">
          <div className="grid gap-4 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 sm:grid-cols-3 sm:p-6">
            <Select label="Exam *" required value={selectedExamId} onChange={(event) => selectExam(event.target.value)}>
              <option value="">Select exam</option>
              {exams.map((exam) => <option key={exam._id} value={exam._id}>{exam.name} · {className(exam)}</option>)}
            </Select>
            <Select label="Subject *" required value={selectedSubjectId} disabled={!schedule.length} onChange={(event) => {
              setSelectedSubjectId(event.target.value);
              setMarksLoading(Boolean(selectedExamId && event.target.value));
            }}>
              <option value="">Select scheduled subject</option>
              {schedule.map((item) => <option key={item._id} value={item.subjectId?._id}>{item.subjectId?.name}</option>)}
            </Select>
            <div className="flex items-end justify-between gap-3">
              <p className="text-sm text-muted" aria-live="polite">
                {enteredMarks}/{marks.length} entered{marksSchedule ? ` · Max ${marksSchedule.maxMarks}` : ""}
              </p>
              <PrimaryButton disabled={!marks.length || marksReadOnly || markRows.some((item) => item.error) || marksSaving} loading={marksSaving} onClick={saveMarks}>Save marks</PrimaryButton>
            </div>
            {marksReadOnly && selectedExam?.status === "published" && (
              <p className="text-sm text-warning sm:col-span-3">This exam is published and marks are locked. Ask an Admin or Principal to unlock it.</p>
            )}
          </div>
          <PremiumDataTable
            permissionModule="exams"
            columns={[
              { field: "rollNumber", header: "Roll no.", style: { minWidth: "7rem" } },
              { field: "name", header: "Student", body: (row) => <PersonCell name={row.name} subtext={row.admissionNo} />, style: { minWidth: "16rem" } },
              { field: "marksObtained", header: "Marks", body: (row) => (
                <div className="min-w-28">
                  <input
                    type="number"
                    aria-label={`Marks for ${row.name}`}
                    min="0"
                    max={marksSchedule?.maxMarks}
                    step="0.01"
                    value={row.isAbsent ? "" : row.marksObtained}
                    disabled={marksReadOnly}
                    onChange={(event) => updateMark(row.studentId, { marksObtained: event.target.value, isAbsent: false })}
                    className={`premium-form-control h-10 w-24 rounded-[var(--radius-control)] border px-3 text-sm tabular-nums outline-none ${row.error ? "premium-form-control--error" : ""}`}
                  />
                  {row.error && <span role="alert" className="mt-1 block text-xs text-danger">{row.error}</span>}
                </div>
              ), style: { minWidth: "10rem" } },
              { field: "isAbsent", header: "Absent", body: (row) => (
                <label className="inline-flex items-center gap-2 text-sm text-[var(--color-text)]">
                  <input type="checkbox" aria-label={`Mark ${row.name} absent`} checked={row.isAbsent} disabled={marksReadOnly} onChange={(event) => updateMark(row.studentId, { isAbsent: event.target.checked, marksObtained: event.target.checked ? 0 : "" })} />
                  Absent
                </label>
              ), style: { minWidth: "8rem" } },
              { field: "remarks", header: "Remarks", body: (row) => (
                <div>
                  <input
                    type="text"
                    aria-label={`Remarks for ${row.name}`}
                    maxLength="500"
                    value={row.remarks}
                    disabled={marksReadOnly}
                    onChange={(event) => updateMark(row.studentId, { remarks: event.target.value })}
                    className="premium-form-control h-10 min-w-36 rounded-[var(--radius-control)] border px-3 text-sm outline-none"
                  />
                  <span className="mt-1 block text-xs text-muted">Optional comment for this subject, shown on the report card.</span>
                </div>
              ), style: { minWidth: "12rem" } },
            ]}
            data={markRows}
            loading={marksLoading}
            error={marksError}
            onRetry={refreshPage}
            title="Marks entry"
            subtitle="Enter scores within the schedule maximum or mark students absent."
            searchPlaceholder="Search students"
            globalFilterFields={["name", "admissionNo", "rollNumber"]}
            emptyTitle="Select an exam and subject"
            emptyMessage="The enrolled students will appear here for marks entry."
          />
        </div>
      )}

      {activeTabForRender === "results" && (
        selfService ? (
          <PremiumDataTable
            permissionModule="results"
            columns={[
              { field: "student.name", header: "Student", body: (row) => <PersonCell name={row.student.name} subtext={row.student.admissionNo} />, style: { minWidth: "15rem" } },
              { field: "exam", header: "Published results", body: (row) => row.results.map((result) => (
                <div key={result._id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                  <span>{result.examTypeId?.name} · {result.examId?.name}</span>
                  <StatusBadge tone={result.isPassed ? "success" : "danger"}>{result.percentage}% · {result.grade} · #{result.rank}</StatusBadge>
                </div>
              )), style: { minWidth: "24rem" } },
              { field: "attendance.percentage", header: "Attendance", body: (row) => `${row.attendance.percentage}%`, style: { minWidth: "8rem" } },
              { field: "download", header: "Report card", body: (row) => (
                <IconButton icon={<FiDownload aria-hidden="true" />} aria-label={`Download report card for ${row.student.name}`} disabled={reportBusy} onClick={() => downloadReportCardsPdf([row], "student-report-card").then(() => notify.success("Report card downloaded")).catch((error) => notify.error(error.message || "Unable to download report card"))} />
              ), style: { minWidth: "8rem" } },
            ]}
            data={personalReports}
            loading={reportLoading}
            error={resultsError}
            onRetry={refreshPage}
            title="My report cards"
            subtitle="Published exam results and year attendance."
            searchPlaceholder="Search report cards"
            emptyTitle="No published report cards"
            emptyMessage="Your report cards will appear after the school publishes exam results."
          />
        ) : (
          <>
            <div className="grid gap-4 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 sm:grid-cols-3 sm:p-6">
              <Select label="Class *" required value={selectedClassId} onChange={(event) => {
                const classId = event.target.value;
                setSelectedClassId(classId);
                const currentExam = exams.find((exam) =>
                  exam._id === selectedResultExamId &&
                  exam.classId?._id === classId &&
                  ["marks_entry", "published"].includes(exam.status),
                );
                setSelectedResultExamId(currentExam?._id || "");
                setResultsLoading(Boolean(currentExam));
                setResultsError("");
                setResultReadiness(null);
                setClassResults([]);
                if (!classId || !currentExam) setResultSummary(null);
              }}>
                <option value="">Select class</option>
                {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} · {schoolClass.section}</option>)}
              </Select>
              <Select label="Exam to review *" required value={selectedResultExamId} onChange={(event) => selectResultExam(event.target.value)}>
                <option value="">Select exam</option>
                {resultExams.map((exam) => <option key={exam._id} value={exam._id}>{exam.name}</option>)}
              </Select>
              <div className="self-center text-sm text-muted">
                <ExamMarksReadiness readiness={resultReadiness} />
              </div>
              <div className="flex flex-wrap items-end justify-end gap-2">
                {selectedResultExam?.status === "marks_entry" && (
                  <>
                    <SecondaryButton disabled={!selectedResultExamId || !resultReadiness?.ready || !canEdit || readOnly} onClick={calculateSelectedResults}>
                      Calculate results
                    </SecondaryButton>
                    <PrimaryButton
                      disabled={!classResults.length || !canEdit || readOnly}
                      onClick={() => setConfirmAction({ exam: selectedResultExam, action: "publish" })}
                    >
                      Publish results
                    </PrimaryButton>
                  </>
                )}
                {selectedResultExam?.status === "published" && (
                  <SecondaryButton
                    icon={<FiDownload aria-hidden="true" />}
                    disabled={!selectedClassId || !canExportResults || reportBusy}
                    loading={reportBusy}
                    onClick={() => downloadClassReports(selectedClassId, selectedResultExamId)}
                  >
                    Download class PDFs
                  </SecondaryButton>
                )}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Pass percentage" value={resultSummary ? `${resultSummary.passPercentage}%` : "—"} icon={<FiAward />} loading={resultsLoading} />
              <StatCard label="Topper" value={resultSummary?.topper?.name || "—"} icon={<FiAward />} loading={resultsLoading} />
              <StatCard label="Class average" value={resultSummary ? `${resultSummary.average}%` : "—"} icon={<FiUsers />} loading={resultsLoading} />
              <StatCard label="Students failed" value={resultSummary?.failCount ?? "—"} icon={<FiUsers />} loading={resultsLoading} />
            </div>
            <PremiumDataTable
              permissionModule="results"
              columns={resultColumns}
              data={selectedClassId && selectedResultExamId ? classResults : []}
              loading={resultsLoading}
              error={resultsError}
              onRetry={() => setRefresh((value) => value + 1)}
              title="Class results"
              subtitle={selectedResultExam ? `${selectedResultExam.name} · ${className(selectedResultExam)} · ${selectedResultExam.status.replace("_", " ")}` : "Choose a class and exam to calculate or review results."}
              searchPlaceholder="Search students"
              globalFilterFields={["name", "admissionNo", "grade"]}
              onExport={() => downloadCsv(classResults, `${selectedResultExam?.name || "exam"}-results`)}
              emptyTitle={!selectedResultExamId ? "Select an exam" : "No calculated results"}
              emptyMessage={!selectedResultExamId
                ? "Choose an exam in marks entry or one that has been published."
                : selectedResultExam?.status === "marks_entry"
                  ? "Calculate results after all marks are entered, then review them before publishing."
                  : "No results are available for this published exam."}
            />
          </>
        )
      )}

      {activeTabForRender === "reportCards" && (
        <div className="space-y-4">
          <Card className="grid gap-4 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
            <Select label="Class *" required value={reportClassId} onChange={(event) => {
              const classId = event.target.value;
              setReportClassId(classId);
              setReportExamId("");
              setReportStudentId("");
              setReportStudents([]);
              setReportStudentsError("");
              setReportStudentsLoading(Boolean(classId));
              setReportCardData(null);
            }}>
              <option value="">Select class</option>
              {classes.filter((schoolClass) => publishedExams.some((exam) => exam.classId?._id === schoolClass._id))
                .map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} · {schoolClass.section}</option>)}
            </Select>
            <Select label="Published exam *" required value={reportExamId} onChange={(event) => {
              setReportExamId(event.target.value);
              setReportStudentId("");
              setReportCardData(null);
            }}>
              <option value="">Select exam</option>
              {reportCardExams.map((exam) => <option key={exam._id} value={exam._id}>{exam.name}</option>)}
            </Select>
            <Select label="Student *" required value={reportStudentId} disabled={!reportClassId || reportStudentsLoading} onChange={(event) => {
              setReportStudentId(event.target.value);
              setReportCardData(null);
            }}>
              <option value="">{reportStudentsLoading ? "Loading students..." : "Select student"}</option>
              {reportStudents.map((student) => <option key={student._id} value={student._id}>{student.userId?.name || "Student"} · {student.admissionNo || student.rollNumber || ""}</option>)}
            </Select>
            <div className="flex flex-wrap items-end gap-2">
              <SecondaryButton
                icon={<FiDownload aria-hidden="true" />}
                disabled={!reportClassId || !reportExamId || !canExportResults || reportBusy}
                loading={reportBusy}
                onClick={() => downloadClassReports(reportClassId, reportExamId)}
              >
                Download class PDFs
              </SecondaryButton>
              <SecondaryButton disabled={!reportStudentId || !reportExamId || reportBusy} loading={reportBusy} onClick={viewStudentReportCard}>
                View report card
              </SecondaryButton>
              <PrimaryButton disabled={!reportStudentId || !reportExamId || reportBusy} loading={reportBusy} onClick={downloadSelectedReportCard}>
                Download PDF
              </PrimaryButton>
            </div>
            {reportStudentsError && (
              <div className="flex items-center gap-3 text-sm text-danger sm:col-span-2 lg:col-span-4" role="alert">
                <span>{reportStudentsError}</span>
                <SecondaryButton onClick={() => {
                  setReportStudentsLoading(true);
                  setRefresh((value) => value + 1);
                }}>Retry</SecondaryButton>
              </div>
            )}
            {!reportClassId && <p className="text-sm text-muted sm:col-span-2 lg:col-span-4">Choose a class with a published exam to list its enrolled students.</p>}
            {reportClassId && !reportStudentsLoading && !reportStudentsError && reportStudents.length === 0 && (
              <p className="text-sm text-muted sm:col-span-2 lg:col-span-4">No active students are enrolled in this class for the selected academic year.</p>
            )}
          </Card>
          <PremiumDataTable
            permissionModule="results"
            columns={[
              { field: "name", header: "Exam", body: (exam) => exam.name, style: { minWidth: "14rem" } },
              { field: "classId", header: "Class", body: (exam) => className(exam), style: { minWidth: "12rem" } },
              { field: "startDate", header: "Date", body: (exam) => <DateCell value={exam.startDate} />, style: { minWidth: "10rem" } },
              { field: "status", header: "Status", body: () => <StatusBadge tone="success">Published</StatusBadge>, style: { minWidth: "8rem" } },
            ]}
            data={reportCardExams}
            loading={loading}
            error={pageError}
            onRetry={refreshPage}
            title="Published exams"
            subtitle="Select an exam, class, and student to view or download report cards."
            searchPlaceholder="Search published exams"
            emptyTitle="No published exams"
            emptyMessage="Published exams will appear here when results are ready."
          />
        </div>
      )}

      {activeTabForRender === "settings" && (
        <div className="space-y-6">
          <PremiumDataTable
            permissionModule="exams"
            columns={[
              { field: "name", header: "Exam type", style: { minWidth: "14rem" } },
              { field: "weightage", header: "Weightage", body: (row) => `${row.weightage}%`, style: { minWidth: "8rem" } },
              { field: "order", header: "Order", style: { minWidth: "6rem" } },
              { field: "isActive", header: "Status", body: (row) => <StatusBadge tone={row.isActive ? "success" : "neutral"}>{row.isActive ? "Active" : "Inactive"}</StatusBadge>, style: { minWidth: "8rem" } },
            ]}
            data={examTypes}
            loading={loading}
            error={pageError}
            onRetry={refreshPage}
            title="Exam types"
            subtitle="Set assessment names, order, and weightage for the year."
            searchPlaceholder="Search exam types"
            onAdd={canCreate && !readOnly ? () => openTypeDialog() : undefined}
            addLabel="Add exam type"
            rowActions={canEdit && !readOnly ? {
              edit: openTypeDialog,
              delete: (type) => runPromise(API.delete(`/exams/types/${type._id}`), { loading: "Deleting exam type...", success: "Exam type deleted", error: (error) => error.response?.data?.message || "Unable to delete exam type" }),
              canDelete: () => canDelete,
              getLabel: (type) => type.name,
            } : undefined}
            emptyTitle="No exam types"
            emptyMessage="Add exam types such as Unit Test, Half Yearly, and Final."
          />
          <PremiumDataTable
            permissionModule="exams"
            columns={[
              { field: "name", header: "Grading scheme", style: { minWidth: "14rem" } },
              { field: "passPercentage", header: "Pass percentage", body: (row) => `${row.passPercentage}%`, style: { minWidth: "9rem" } },
              { field: "ranges", header: "Grades", body: (row) => row.ranges.map((range) => range.grade).join(" · "), style: { minWidth: "16rem" } },
              { field: "isDefault", header: "Default", body: (row) => <StatusBadge tone={row.isDefault ? "success" : "neutral"}>{row.isDefault ? "Default" : "Additional"}</StatusBadge>, style: { minWidth: "8rem" } },
            ]}
            data={gradingSchemes}
            loading={loading}
            error={pageError}
            onRetry={refreshPage}
            title="Grading schemes"
            subtitle="Set percentage ranges, grade points, and the pass threshold."
            searchPlaceholder="Search grading schemes"
            onAdd={canCreate && !readOnly ? () => openSchemeDialog() : undefined}
            addLabel="Add grading scheme"
            rowActions={canEdit && !readOnly ? {
              edit: openSchemeDialog,
              delete: (scheme) => runPromise(API.delete(`/exams/grading-schemes/${scheme._id}`), { loading: "Deleting grading scheme...", success: "Grading scheme deleted", error: (error) => error.response?.data?.message || "Unable to delete grading scheme" }),
              canDelete: (scheme) => canDelete && !scheme.isDefault,
              getLabel: (scheme) => scheme.name,
            } : undefined}
            emptyTitle="No grading schemes"
            emptyMessage="Create a grading scheme before calculating published results."
          />
        </div>
      )}

      <ViewDialog
        visible={reportCardDialog}
        onHide={() => setReportCardDialog(false)}
        title={`${reportCardData?.student?.name || "Student"} · Report card`}
        subtitle={`${reportCardData?.academicYear || ""} · ${reportCardData?.results?.[0]?.examId?.name || ""}`}
        status={reportCardData?.results?.[0] && (
          <StatusBadge tone={reportCardData.results[0].isPassed ? "success" : "danger"}>
            {reportCardData.results[0].percentage}% · {reportCardData.results[0].grade}
          </StatusBadge>
        )}
        size="lg"
      >
        {reportCardData?.results?.[0] ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <p className="text-sm text-muted">Class <span className="font-medium text-[var(--color-text)]">{reportCardData.student.className} {reportCardData.student.section}</span></p>
              <p className="text-sm text-muted">Rank <span className="font-medium text-[var(--color-text)]">{reportCardData.results[0].rank}</span></p>
              <p className="text-sm text-muted">Total <span className="font-medium text-[var(--color-text)]">{reportCardData.results[0].total} / {reportCardData.results[0].maxTotal}</span></p>
              <p className="text-sm text-muted">Attendance <span className="font-medium text-[var(--color-text)]">{reportCardData.attendance?.percentage || 0}%</span></p>
            </div>
            <div className="overflow-x-auto rounded-control border border-[var(--color-border)]">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <thead className="bg-[var(--color-surface)] text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Subject</th>
                    <th className="px-3 py-2 font-medium">Marks</th>
                    <th className="px-3 py-2 font-medium">Grade</th>
                    <th className="px-3 py-2 font-medium">Result</th>
                    <th className="px-3 py-2 font-medium">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {reportCardData.results[0].subjects.map((subject) => (
                    <tr key={subject.scheduleId || subject.subjectId?._id} className="border-t border-[var(--color-border)]">
                      <td className="px-3 py-2">{subject.subjectId?.name || "Subject"}</td>
                      <td className="px-3 py-2 tabular-nums">{subject.marksObtained} / {subject.maxMarks}</td>
                      <td className="px-3 py-2">{subject.grade || "—"}</td>
                      <td className="px-3 py-2">{subject.isPassed ? "Pass" : "Fail"}</td>
                      <td className="px-3 py-2">{subject.remarks || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted">No report-card results are available for this exam.</p>
        )}
      </ViewDialog>

      <FormDialog
        key={`${examDialog}-${editingExam?._id || "new"}`}
        visible={examDialog}
        onHide={() => setExamDialog(false)}
        title={editingExam ? "Edit exam" : "Create exam"}
        subtitle="Set the assessment name, type, class, and date range."
        size="md"
        saving={saving}
        onSubmit={saveExam}
        submitLabel={editingExam ? "Save changes" : "Create exam"}
      >
        <EntityNameInput label="Exam name *" required value={examForm.name} onChange={(event) => setExamForm((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. Mathematics Unit Test" />
        <Select label="Exam type *" required value={examForm.examTypeId} onChange={(event) => setExamForm((current) => ({ ...current, examTypeId: event.target.value }))}>
          <option value="">Select exam type</option>
          {examTypes.filter((type) => type.isActive).map((type) => <option key={type._id} value={type._id}>{type.name} · {type.weightage}%</option>)}
        </Select>
        <Select label="Class and section *" required value={examForm.classId} onChange={(event) => setExamForm((current) => ({ ...current, classId: event.target.value }))}>
          <option value="">Select class</option>
          {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} · {schoolClass.section}</option>)}
        </Select>
        <div>
          <Select label="Status *" required value={examForm.status} onChange={(event) => setExamForm((current) => ({ ...current, status: event.target.value }))}>
            <option value="draft">Draft</option>
            <option value="ongoing">Ongoing</option>
            <option value="marks_entry">Marks entry</option>
          </Select>
          <p className="mt-1.5 text-xs text-muted">Draft: setup only. Ongoing: exam is in progress. Marks entry: accept marks. Published: results are finalized and visible.</p>
        </div>
        <Input label="Start date *" required type="date" min={shortDate(selectedYear?.startDate)} max={shortDate(selectedYear?.endDate)} value={examForm.startDate} onChange={(event) => setExamForm((current) => ({ ...current, startDate: event.target.value }))} />
        <Input label="End date *" required type="date" min={examForm.startDate || shortDate(selectedYear?.startDate)} max={shortDate(selectedYear?.endDate)} value={examForm.endDate} onChange={(event) => setExamForm((current) => ({ ...current, endDate: event.target.value }))} />
      </FormDialog>

      <FormDialog
        key={`${scheduleDialog}-${editingSchedule?._id || "new"}`}
        visible={scheduleDialog}
        onHide={() => setScheduleDialog(false)}
        title={editingSchedule ? "Edit scheduled subject" : "Add scheduled subject"}
        subtitle="Set the exam date, time, and marks limits."
        saving={saving}
        onSubmit={saveSchedule}
      >
        <Select label="Subject *" required disabled={Boolean(editingSchedule)} value={scheduleForm.subjectId} onChange={(event) => setScheduleForm((current) => ({ ...current, subjectId: event.target.value }))}>
          <option value="">Select subject</option>
          {subjects.map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
        </Select>
        <Input label="Exam date *" required type="date" min={shortDate(selectedExam?.startDate)} max={shortDate(selectedExam?.endDate)} value={scheduleForm.date} onChange={(event) => setScheduleForm((current) => ({ ...current, date: event.target.value }))} />
        <CalendarDateWarning date={scheduleForm.date} classId={selectedExam?.classId?._id || selectedExam?.classId} purpose="The exam schedule" />
        <Input label="Start time" type="time" value={scheduleForm.startTime} onChange={(event) => setScheduleForm((current) => ({ ...current, startTime: event.target.value }))} />
        <Input label="End time" type="time" value={scheduleForm.endTime} onChange={(event) => setScheduleForm((current) => ({ ...current, endTime: event.target.value }))} />
        <Input label="Maximum marks *" required type="number" min="1" max="10000" value={scheduleForm.maxMarks} onChange={(event) => setScheduleForm((current) => ({ ...current, maxMarks: Number(event.target.value) }))} />
        <Input label="Pass marks *" required type="number" min="0" max={scheduleForm.maxMarks} value={scheduleForm.passMarks} onChange={(event) => setScheduleForm((current) => ({ ...current, passMarks: Number(event.target.value) }))} />
      </FormDialog>

      <FormDialog
        key={`${typeDialog}-${editingType?._id || "new"}`}
        visible={typeDialog}
        onHide={() => setTypeDialog(false)}
        title={editingType ? "Edit exam type" : "Add exam type"}
        subtitle={`Active exam type weightages must total 100% before results can be calculated (currently ${Number(activeWeightTotal.toFixed(2))}%).`}
        saving={saving}
        onSubmit={saveType}
      >
        <EntityNameInput label="Name *" required value={typeForm.name} onChange={(event) => setTypeForm((current) => ({ ...current, name: event.target.value }))} />
        <div>
          <Input label="Weightage *" required type="number" min="0" max="100" step="0.01" value={typeForm.weightage} onChange={(event) => setTypeForm((current) => ({ ...current, weightage: Number(event.target.value) }))} />
          <p className="mt-1.5 text-xs text-muted">Share of the overall result used for weighted calculations.</p>
        </div>
        <div>
          <Input label="Display order" type="number" min="0" max="1000" value={typeForm.order} onChange={(event) => setTypeForm((current) => ({ ...current, order: Number(event.target.value) }))} />
          <p className="mt-1.5 text-xs text-muted">Lower numbers appear earlier in the exam type list.</p>
        </div>
        <div>
          <label className="flex items-center gap-2 text-sm font-medium text-[var(--color-text)]">
            <input type="checkbox" checked={typeForm.isActive} onChange={(event) => setTypeForm((current) => ({ ...current, isActive: event.target.checked }))} />
            Active
          </label>
          <p className="mt-1.5 text-xs text-muted">Only active exam types can be selected for new exams.</p>
        </div>
      </FormDialog>

      <FormDialog
        key={`${schemeDialog}-${editingScheme?._id || "new"}`}
        visible={schemeDialog}
        onHide={() => setSchemeDialog(false)}
        title={editingScheme ? "Edit grading scheme" : "Add grading scheme"}
        subtitle="Define non-overlapping percentage ranges and grade points."
        size="lg"
        saving={saving}
        onSubmit={saveScheme}
      >
        <EntityNameInput label="Scheme name *" required value={schemeForm.name} onChange={(event) => setSchemeForm((current) => ({ ...current, name: event.target.value }))} />
        <Input label="Pass percentage *" required type="number" min="0" max="100" step="0.01" value={schemeForm.passPercentage} onChange={(event) => setSchemeForm((current) => ({ ...current, passPercentage: Number(event.target.value) }))} />
        <label className="flex items-center gap-2 text-sm font-medium text-[var(--color-text)] md:col-span-2">
          <input type="checkbox" checked={schemeForm.isDefault} onChange={(event) => setSchemeForm((current) => ({ ...current, isDefault: event.target.checked }))} />
          Use as the default grading scheme
        </label>
        <div className="space-y-3 md:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--color-text)]">Grade ranges</h3>
            <SecondaryButton disabled={schemeForm.ranges.length >= 12} onClick={() => setSchemeForm((current) => ({ ...current, ranges: [...current.ranges, { grade: "", minPercentage: 0, maxPercentage: 0, gradePoint: 0 }] }))}>Add range</SecondaryButton>
          </div>
          {schemeForm.ranges.map((range, index) => (
            <div key={`${index}-${range.grade}`} className="grid grid-cols-2 gap-3 rounded-control border border-[var(--color-border)] p-3 sm:grid-cols-5">
              <Input label="Grade" required maxLength={12} value={range.grade} onChange={(event) => changeRange(index, "grade", event.target.value)} />
              <Input label="Minimum %" required type="number" min="0" max="100" step="0.01" value={range.minPercentage} onChange={(event) => changeRange(index, "minPercentage", event.target.value)} />
              <Input label="Maximum %" required type="number" min="0" max="100" step="0.01" value={range.maxPercentage} onChange={(event) => changeRange(index, "maxPercentage", event.target.value)} />
              <Input label="Grade points" required type="number" min="0" max="10" step="0.1" value={range.gradePoint} onChange={(event) => changeRange(index, "gradePoint", event.target.value)} />
              <div className="flex items-end justify-end">
                <IconButton icon={<FiPlus className="rotate-45" aria-hidden="true" />} aria-label={`Remove ${range.grade || "grade"} range`} variant="danger" size="sm" disabled={schemeForm.ranges.length <= 1} onClick={() => setSchemeForm((current) => ({ ...current, ranges: current.ranges.filter((_, rangeIndex) => rangeIndex !== index) }))} />
              </div>
            </div>
          ))}
        </div>
      </FormDialog>

      <ConfirmPopup
        visible={Boolean(confirmAction)}
        onHide={() => setConfirmAction(null)}
        header={`${confirmAction?.action === "publish" ? "Publish" : confirmAction?.action === "unlock" ? "Unlock marks for" : "Unpublish"} ${confirmAction?.exam?.name || "exam"}?`}
        message={confirmAction?.action === "publish"
          ? "All scheduled subjects must have complete marks for every enrolled student. Published marks become locked."
          : "This changes the exam back to marks entry. Existing marks remain available."}
        acceptLabel={confirmAction?.action === "publish" ? "Publish exam" : confirmAction?.action === "unlock" ? "Unlock marks" : "Unpublish exam"}
        accept={async () => {
          if (confirmAction) await changeExamState(confirmAction.exam, confirmAction.action);
          setConfirmAction(null);
        }}
      />
    </section>
  );
}
