import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { Link, useSearchParams } from "react-router-dom";
import { FiCalendar, FiClock, FiCopy, FiDownload, FiPlus, FiTrash2, FiUsers } from "react-icons/fi";
import API from "../services/api";
import PageHeader from "../components/UI/PageHeader";
import StatCard from "../components/UI/StatCard";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import FormDialog from "../components/UI/FormDialog";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import Input from "../components/UI/Input";
import Select from "../components/UI/Select";
import Tabs from "../components/UI/Tabs";
import StatusBadge from "../components/UI/StatusBadge";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import IconButton from "../components/UI/IconButton";
import Card from "../components/ui/Card";
import { usePermission } from "../features/auth/permissions";
import { notify } from "../utils/toast.jsx";
import { downloadTimetablePdf } from "../utils/timetablePdf";
import CalendarDateWarning from "../components/CalendarDateWarning";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_LABELS = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
};
const periodTypeLabels = { class: "Class", break: "Break", lunch: "Lunch", assembly: "Assembly" };
const localDate = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
const dayForDate = (value) => DAYS[new Date(`${value}T12:00:00`).getDay() - 1] || "";
const classLabel = (schoolClass) => `${schoolClass.className} · ${schoolClass.section}`;
const idString = (value) => String(value?._id || value || "");
const emptyEntry = () => ({
  templateId: "",
  classId: "",
  day: "monday",
  periodOrder: 1,
  subjectId: "",
  teacherId: "",
  room: "",
});
const emptyTemplate = () => ({
  name: "",
  workingDays: [...DAYS],
  isDefault: false,
  periods: [
    { name: "Period 1", startTime: "08:00", endTime: "08:45", type: "class", order: 1 },
    { name: "Break", startTime: "08:45", endTime: "09:00", type: "break", order: 2 },
  ],
});
const errorMessage = (error, fallback) => error.response?.data?.message || fallback;

export default function TimetablePage() {
  const [searchParams] = useSearchParams();
  const user = useSelector((state) => state.auth.user);
  const selectedYearId = useSelector((state) => state.academicYear.selectedYearId);
  const selectedYear = useSelector((state) => state.academicYear.years.find((year) => year._id === selectedYearId));
  const canView = usePermission("timetable", "view");
  const canCreate = usePermission("timetable", "create");
  const canEdit = usePermission("timetable", "edit");
  const canExport = usePermission("timetable", "export");
  const roleName = user?.roleName;
  const isLeader = ["Super Admin", "Admin", "Org Admin", "Branch Admin", "Principal"].includes(roleName)
    || user?.role === "admin";
  const readOnly = selectedYear?.status === "closed";
  const canManage = isLeader && canCreate && canEdit && !readOnly;
  const userId = user?._id || user?.id || "";
  const [activeTab, setActiveTab] = useState(() =>
    searchParams.get("tab") === "substitutions" ? "substitutions" : "class");
  const [templates, setTemplates] = useState([]);
  const [classes, setClasses] = useState([]);
  const [classSubjects, setClassSubjects] = useState([]);
  const [classSubjectsLoading, setClassSubjectsLoading] = useState(false);
  const [classSubjectsError, setClassSubjectsError] = useState("");
  const [teachers, setTeachers] = useState([]);
  const [resourceLoading, setResourceLoading] = useState(true);
  const [resourcesYearId, setResourcesYearId] = useState("");
  const [pageError, setPageError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedTeacherId, setSelectedTeacherId] = useState(userId);
  const [classSchedule, setClassSchedule] = useState(null);
  const [classScheduleError, setClassScheduleError] = useState("");
  const [classLoading, setClassLoading] = useState(true);
  const [teacherSchedule, setTeacherSchedule] = useState(null);
  const [teacherScheduleError, setTeacherScheduleError] = useState("");
  const [teacherLoading, setTeacherLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState(searchParams.get("date") || "");
  const [teacherFilter, setTeacherFilter] = useState(searchParams.get("teacherId") || "");
  const [substitutions, setSubstitutions] = useState([]);
  const [substitutionsLoading, setSubstitutionsLoading] = useState(true);
  const [substitutionError, setSubstitutionError] = useState("");
  const [entryDialog, setEntryDialog] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [entryForm, setEntryForm] = useState(emptyEntry);
  const [assignedTeachers, setAssignedTeachers] = useState([]);
  const [assignedTeachersLoading, setAssignedTeachersLoading] = useState(false);
  const [assignedTeacherError, setAssignedTeacherError] = useState("");
  const [hasAssignedTeachers, setHasAssignedTeachers] = useState(false);
  const [templateDialog, setTemplateDialog] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [templateForm, setTemplateForm] = useState(emptyTemplate);
  const [copyDialog, setCopyDialog] = useState(false);
  const [copySourceClassId, setCopySourceClassId] = useState("");
  const [copyExistingCount, setCopyExistingCount] = useState(0);
  const [copyReplaceConfirm, setCopyReplaceConfirm] = useState(false);
  const [substitutionDialog, setSubstitutionDialog] = useState(false);
  const [editingSubstitution, setEditingSubstitution] = useState(null);
  const [substitutionForm, setSubstitutionForm] = useState({
    date: localDate(),
    entryId: "",
    substituteTeacherId: "",
    reason: "",
  });
  const [absentTeacherId, setAbsentTeacherId] = useState("");
  const [affectedEntries, setAffectedEntries] = useState([]);
  const [affectedEntriesLoading, setAffectedEntriesLoading] = useState(false);
  const [affectedEntriesError, setAffectedEntriesError] = useState("");
  const [freeTeachers, setFreeTeachers] = useState([]);
  const [freeTeachersLoading, setFreeTeachersLoading] = useState(false);
  const [freeTeachersError, setFreeTeachersError] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);

  const visibleTabs = useMemo(() => [
    { value: "class", label: "Class Timetable" },
    { value: "teacher", label: "Teacher Timetable" },
    ...(isLeader ? [
      { value: "periods", label: "Periods Setup" },
      { value: "substitutions", label: "Substitutions" },
    ] : []),
  ], [isLeader]);
  const activeTabForRender = visibleTabs.some((tab) => tab.value === activeTab) ? activeTab : "class";

  useEffect(() => {
    let active = true;
    const requests = [API.get("/timetable/templates")];
    if (isLeader) {
      requests.push(
        API.get("/classes", { params: { page: 1, limit: 100 } }),
        API.get("/teachers", { params: { page: 1, limit: 100, status: "active" } }),
      );
    } else {
      requests.push(API.get("/classes/my-subjects"));
    }
    Promise.all(requests)
      .then((responses) => {
        if (!active) return;
        const [templateResponse, nonLeaderOrClassResponse] = responses;
        const nextTemplates = templateResponse.data.data || [];
        setTemplates(nextTemplates);
        if (isLeader) {
          setClasses(nonLeaderOrClassResponse.data.data || []);
          setTeachers(responses[2].data.data || []);
        } else {
          const uniqueClasses = new Map();
          (nonLeaderOrClassResponse.data.data || []).forEach((mapping) => {
            if (mapping.classId?._id) uniqueClasses.set(mapping.classId._id, mapping.classId);
          });
          setClasses([...uniqueClasses.values()]);
        }
        setSelectedTemplateId((current) => nextTemplates.some((template) => template._id === current)
          ? current
          : nextTemplates.find((template) => template.isDefault)?._id || nextTemplates[0]?._id || "");
        setSelectedClassId((current) => {
          const available = isLeader
            ? nonLeaderOrClassResponse.data.data || []
            : [...new Map((nonLeaderOrClassResponse.data.data || [])
              .filter((mapping) => mapping.classId?._id)
              .map((mapping) => [mapping.classId._id, mapping.classId])).values()];
          return available.some((schoolClass) => schoolClass._id === current)
            ? current
            : available[0]?._id || "";
        });
        if (isLeader) {
          const activeTeachers = responses[2].data.data || [];
          setSelectedTeacherId((current) =>
            activeTeachers.some((teacher) => teacher._id === current)
              ? current
              : activeTeachers[0]?._id || "",
          );
        } else {
          setSelectedTeacherId(userId);
        }
        setPageError("");
        setClassLoading(true);
        setTeacherLoading(true);
        setSubstitutionsLoading(true);
        setResourcesYearId(selectedYearId);
      })
      .catch((error) => {
        if (active) setPageError(errorMessage(error, "Unable to load timetable setup"));
      })
      .finally(() => {
        if (active) setResourceLoading(false);
      });
    return () => { active = false; };
  }, [selectedYearId, refresh, isLeader, userId]);

  useEffect(() => {
    let active = true;
    if (!selectedClassId || resourcesYearId !== selectedYearId) return undefined;
    API.get(`/classes/${selectedClassId}/subjects`)
      .then((response) => {
        if (active) setClassSubjects(response.data.data || []);
      })
      .catch((error) => {
        if (!active) return;
        setClassSubjects([]);
        setClassSubjectsError(errorMessage(error, "Unable to load class subjects"));
      })
      .finally(() => {
        if (active) setClassSubjectsLoading(false);
      });
    return () => { active = false; };
  }, [selectedClassId, resourcesYearId, selectedYearId, refresh]);

  useEffect(() => {
    if (activeTab !== "class" || resourcesYearId !== selectedYearId) return undefined;
    if (!selectedClassId || !selectedTemplateId) return undefined;
    let active = true;
    API.get("/timetable/class", { params: { classId: selectedClassId, templateId: selectedTemplateId } })
      .then((response) => {
        if (active) {
          setClassSchedule(response.data.data);
          setClassScheduleError("");
        }
      })
      .catch((error) => {
        if (active) {
          setClassSchedule(null);
          setClassScheduleError(errorMessage(error, "Unable to load class timetable"));
        }
      })
      .finally(() => {
        if (active) setClassLoading(false);
      });
    return () => { active = false; };
  }, [activeTab, selectedClassId, selectedTemplateId, refresh, resourcesYearId, selectedYearId]);

  useEffect(() => {
    if (activeTab !== "teacher" || resourcesYearId !== selectedYearId) return undefined;
    if (!selectedTeacherId) return undefined;
    let active = true;
    API.get("/timetable/teacher", { params: { teacherId: selectedTeacherId } })
      .then((response) => {
        if (active) {
          setTeacherSchedule(response.data.data);
          setTeacherScheduleError("");
        }
      })
      .catch((error) => {
        if (active) {
          setTeacherSchedule(null);
          setTeacherScheduleError(errorMessage(error, "Unable to load teacher timetable"));
        }
      })
      .finally(() => {
        if (active) setTeacherLoading(false);
      });
    return () => { active = false; };
  }, [activeTab, selectedTeacherId, refresh, resourcesYearId, selectedYearId]);

  useEffect(() => {
    if (activeTab !== "substitutions" || resourcesYearId !== selectedYearId) return undefined;
    let active = true;
    const params = {};
    if (dateFilter) params.date = dateFilter;
    if (teacherFilter) params.teacherId = teacherFilter;
    API.get("/timetable/substitutions", { params })
      .then((response) => {
        if (!active) return;
        setSubstitutions(response.data.data || []);
        setSubstitutionError("");
      })
      .catch((error) => {
        if (active) setSubstitutionError(errorMessage(error, "Unable to load substitutions"));
      })
      .finally(() => {
        if (active) setSubstitutionsLoading(false);
      });
    return () => { active = false; };
  }, [activeTab, dateFilter, teacherFilter, refresh, resourcesYearId, selectedYearId]);

  useEffect(() => {
    if (!substitutionDialog || resourcesYearId !== selectedYearId || !absentTeacherId || !substitutionForm.date) {
      return undefined;
    }
    let active = true;
    API.get("/timetable/teacher", { params: { teacherId: absentTeacherId } })
      .then((response) => {
        if (!active) return;
        const day = dayForDate(substitutionForm.date);
        setAffectedEntries((response.data.data?.entries || []).filter((entry) => entry.day === day));
      })
      .catch((error) => {
        if (active) {
          setAffectedEntries([]);
          setAffectedEntriesError(errorMessage(error, "Unable to load the teacher's periods"));
        }
      })
      .finally(() => {
        if (active) setAffectedEntriesLoading(false);
      });
    return () => { active = false; };
  }, [substitutionDialog, absentTeacherId, substitutionForm.date, resourcesYearId, selectedYearId]);

  useEffect(() => {
    if (!substitutionDialog || resourcesYearId !== selectedYearId || !substitutionForm.date || !substitutionForm.entryId) {
      return undefined;
    }
    let active = true;
    const params = { date: substitutionForm.date, entryId: substitutionForm.entryId };
    if (editingSubstitution?._id) params.excludeId = editingSubstitution._id;
    API.get("/timetable/free-teachers", { params })
      .then((response) => {
        if (active) setFreeTeachers(response.data.data || []);
      })
      .catch((error) => {
        if (active) {
          setFreeTeachers([]);
          setFreeTeachersError(errorMessage(error, "Unable to find free teachers"));
        }
      })
      .finally(() => {
        if (active) setFreeTeachersLoading(false);
      });
    return () => { active = false; };
  }, [substitutionDialog, substitutionForm.date, substitutionForm.entryId, editingSubstitution, resourcesYearId, selectedYearId]);

  const activeTemplate = templates.find((template) => template._id === selectedTemplateId);
  const currentClass = classes.find((schoolClass) => schoolClass._id === selectedClassId);
  const classSubjectOptions = useMemo(() => {
    const unique = new Map();
    classSubjects.forEach((mapping) => {
      const subject = mapping.subjectId;
      if (subject?._id) unique.set(String(subject._id), subject);
    });
    return [...unique.values()];
  }, [classSubjects]);
  const classEntries = classSchedule?.entries || [];
  const teacherEntries = teacherSchedule?.entries || [];
  const resourcesPending = resourceLoading || (resourcesYearId !== selectedYearId && !pageError);
  const classCount = classes.length;
  const periodCount = activeTemplate?.periods?.filter((period) => period.type === "class").length || 0;
  const timetableEntryCount = classEntries.length;

  const setRefreshWithLoading = () => {
    if (activeTabForRender === "class") setClassLoading(true);
    if (activeTabForRender === "teacher") setTeacherLoading(true);
    if (activeTabForRender === "substitutions") setSubstitutionsLoading(true);
    setResourceLoading(true);
    setRefresh((value) => value + 1);
  };
  const runPromise = async (promise, messages, onSuccess = setRefreshWithLoading) => {
    try {
      await notify.promise(promise, messages);
      onSuccess();
      return true;
    } catch {
      return false;
    }
  };
  const changeTab = (tab) => {
    setActiveTab(tab);
    if (tab === "class") setClassLoading(Boolean(selectedClassId && selectedTemplateId));
    if (tab === "teacher") setTeacherLoading(Boolean(selectedTeacherId));
    if (tab === "substitutions") setSubstitutionsLoading(true);
  };

  const loadAssignedTeachers = (classId, subjectId) => {
    setAssignedTeachers([]);
    setHasAssignedTeachers(false);
    setAssignedTeacherError("");
    if (!classId || !subjectId) {
      setAssignedTeachersLoading(false);
      return;
    }
    setAssignedTeachersLoading(classSubjectsLoading);
    const options = new Map();
    classSubjects
      .filter((mapping) => idString(mapping.subjectId) === String(subjectId))
      .forEach((mapping) => {
        if (mapping.teacherId?._id) options.set(idString(mapping.teacherId), mapping.teacherId);
      });
    setHasAssignedTeachers(options.size > 0);
    setAssignedTeachers([...options.values()].sort((left, right) =>
      (left.name || "").localeCompare(right.name || ""),
    ));
    setAssignedTeachersLoading(false);
  };

  const openEntryDialog = (day, period, entry = null) => {
    setEditingEntry(entry);
    const nextForm = entry ? {
      templateId: idString(entry.templateId) || selectedTemplateId,
      classId: idString(entry.classId) || selectedClassId,
      day: entry.day,
      periodOrder: entry.periodOrder,
      subjectId: idString(entry.subjectId),
      teacherId: idString(entry.teacherId),
      room: entry.room || "",
    } : {
      ...emptyEntry(),
      templateId: selectedTemplateId,
      classId: selectedClassId,
      day,
      periodOrder: period.order,
    };
    setEntryForm(nextForm);
    loadAssignedTeachers(nextForm.classId, nextForm.subjectId);
    setEntryDialog(true);
  };
  const saveEntry = async (event) => {
    event.preventDefault();
    setSaving(true);
    const success = await runPromise(
      editingEntry
        ? API.put(`/timetable/entries/${editingEntry._id}`, entryForm)
        : API.post("/timetable/entries", entryForm),
      {
        loading: editingEntry ? "Updating timetable period..." : "Adding timetable period...",
        success: editingEntry ? "Timetable period updated" : "Timetable period added",
        error: (error) => errorMessage(error, "Unable to save timetable period"),
      },
    );
    if (success) setEntryDialog(false);
    setSaving(false);
    return success;
  };
  const removeEntry = (entry) => runPromise(
    API.delete(`/timetable/entries/${entry._id}`),
    {
      loading: "Removing timetable period...",
      success: "Timetable period removed",
      error: (error) => errorMessage(error, "Unable to remove timetable period"),
    },
  );

  const openTemplateDialog = (template = null) => {
    setEditingTemplate(template);
    setTemplateForm(template ? {
      name: template.name,
      workingDays: [...template.workingDays],
      isDefault: template.isDefault,
      periods: template.periods.map((period) => ({ ...period })),
    } : emptyTemplate());
    setTemplateDialog(true);
  };
  const saveTemplate = async (event) => {
    event.preventDefault();
    setSaving(true);
    const success = await runPromise(
      editingTemplate
        ? API.put(`/timetable/templates/${editingTemplate._id}`, templateForm)
        : API.post("/timetable/templates", templateForm),
      {
        loading: editingTemplate ? "Updating period template..." : "Creating period template...",
        success: editingTemplate ? "Period template updated" : "Period template created",
        error: (error) => errorMessage(error, "Unable to save period template"),
      },
    );
    if (success) setTemplateDialog(false);
    setSaving(false);
    return success;
  };
  const updatePeriod = (index, key, value) => setTemplateForm((current) => ({
    ...current,
    periods: current.periods.map((period, periodIndex) => periodIndex === index
      ? { ...period, [key]: key === "order" ? Number(value) : value }
      : period),
  }));
  const removeTemplate = (template) => runPromise(
    API.delete(`/timetable/templates/${template._id}`),
    {
      loading: "Deleting period template...",
      success: "Period template deleted",
      error: (error) => errorMessage(error, "Unable to delete period template"),
    },
  );

  const openSubstitutionDialog = (item = null) => {
    setEditingSubstitution(item);
    const originalTeacher = item?.originalTeacherId?._id || "";
    setAbsentTeacherId(originalTeacher);
    setAffectedEntries([]);
    setAffectedEntriesLoading(Boolean(item));
    setAffectedEntriesError("");
    setFreeTeachers([]);
    setFreeTeachersError("");
    setFreeTeachersLoading(Boolean(item));
    setSubstitutionForm(item ? {
      date: localDate(new Date(item.date)),
      entryId: item.timetableEntryId?._id || "",
      substituteTeacherId: item.substituteTeacherId?._id || "",
      reason: item.reason || "",
    } : {
      date: localDate(),
      entryId: "",
      substituteTeacherId: "",
      reason: "",
    });
    setSubstitutionDialog(true);
  };
  const saveSubstitution = async (event) => {
    event.preventDefault();
    setSaving(true);
    const success = await runPromise(
      editingSubstitution
        ? API.put(`/timetable/substitutions/${editingSubstitution._id}`, substitutionForm)
        : API.post("/timetable/substitutions", substitutionForm),
      {
        loading: editingSubstitution ? "Updating substitution..." : "Saving substitution...",
        success: editingSubstitution ? "Substitution updated" : "Substitution saved",
        error: (error) => errorMessage(error, "Unable to save substitution"),
      },
    );
    if (success) setSubstitutionDialog(false);
    setSaving(false);
    return success;
  };
  const removeSubstitution = (item) => runPromise(
    API.delete(`/timetable/substitutions/${item._id}`),
    {
      loading: "Deleting substitution...",
      success: "Substitution deleted",
      error: (error) => errorMessage(error, "Unable to delete substitution"),
    },
  );

  const copyTimetable = async (event, replaceExisting = false) => {
    event?.preventDefault();
    setSaving(true);
    try {
      await API.post("/timetable/copy", {
        sourceClassId: copySourceClassId,
        targetClassId: selectedClassId,
        templateId: selectedTemplateId,
        replaceExisting,
      });
      notify.success("Class timetable copied");
      setCopyDialog(false);
      setCopyReplaceConfirm(false);
      setCopyExistingCount(0);
      setRefreshWithLoading();
      return true;
    } catch (error) {
      const response = error.response?.data;
      if (response?.code === "TIMETABLE_TARGET_NOT_EMPTY") {
        setCopyExistingCount(response.existingCount);
        setCopyReplaceConfirm(true);
        return false;
      }
      notify.error(errorMessage(error, "Unable to copy class timetable"));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const exportPdf = async (title, subtitle, template, entries, branding) => {
    setExporting(true);
    try {
      await downloadTimetablePdf({
        title,
        subtitle,
        template,
        entries,
        branding,
        fileName: `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-timetable`,
      });
      notify.success("Timetable PDF downloaded");
    } catch (error) {
      notify.error(errorMessage(error, "Unable to export timetable PDF"));
    } finally {
      setExporting(false);
    }
  };

  const templateColumns = [
    { field: "name", header: "Template", sortable: true, style: { minWidth: "14rem" } },
    { field: "workingDays", header: "Working days", body: (row) => row.workingDays.map((day) => DAY_LABELS[day].slice(0, 3)).join(", "), style: { minWidth: "12rem" } },
    { field: "periods", header: "Periods", body: (row) => row.periods.filter((period) => period.type === "class").length, style: { minWidth: "8rem" } },
    { field: "isDefault", header: "Default", body: (row) => <StatusBadge tone={row.isDefault ? "success" : "neutral"}>{row.isDefault ? "Default" : "Additional"}</StatusBadge>, style: { minWidth: "8rem" } },
  ];
  const substitutionColumns = [
    { field: "date", header: "Date", body: (row) => new Date(row.date).toLocaleDateString(), sortable: true, style: { minWidth: "9rem" } },
    { field: "originalTeacherId.name", header: "Absent teacher", body: (row) => row.originalTeacherId?.name || "—", style: { minWidth: "12rem" } },
    { field: "substituteTeacherId.name", header: "Substitute", body: (row) => row.substituteTeacherId?.name || "—", style: { minWidth: "12rem" } },
    { field: "timetableEntryId.classId.className", header: "Class", body: (row) => row.timetableEntryId?.classId ? classLabel(row.timetableEntryId.classId) : "—", style: { minWidth: "10rem" } },
    { field: "timetableEntryId.subjectId.name", header: "Subject", body: (row) => row.timetableEntryId?.subjectId?.name || "—", style: { minWidth: "10rem" } },
    { field: "periodOrder", header: "Period", body: (row) => `Period ${row.periodOrder}`, style: { minWidth: "8rem" } },
    { field: "reason", header: "Reason", body: (row) => row.reason || "—", style: { minWidth: "12rem" } },
  ];

  const templateActions = canManage ? {
    edit: openTemplateDialog,
    delete: removeTemplate,
    canDelete: (template) => !template.isDefault || templates.length > 1,
    moreActions: (template) => template.isDefault ? [] : [{
      label: "Set as default",
      onSelect: () => runPromise(
        API.put(`/timetable/templates/${template._id}`, { ...template, isDefault: true }),
        { loading: "Setting default period template...", success: "Default period template updated", error: (error) => errorMessage(error, "Unable to set default template") },
      ),
    }],
    getLabel: (template) => template.name,
  } : undefined;

  const substitutionActions = canManage ? {
    edit: openSubstitutionDialog,
    delete: removeSubstitution,
    getLabel: (item) => `${item.originalTeacherId?.name || "Teacher"} substitution`,
  } : undefined;

  if (!canView) return null;

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Timetable"
        subtitle={`Plan class periods and teacher coverage${selectedYear?.name ? ` · ${selectedYear.name}` : ""}.`}
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Academics", "Timetable"]}
        actions={readOnly ? <StatusBadge tone="neutral">Read only</StatusBadge> : undefined}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Classes" value={classCount} icon={<FiUsers />} loading={resourcesPending} />
        <StatCard label="Class periods" value={periodCount} icon={<FiClock />} loading={resourcesPending} />
        <StatCard label="Scheduled periods" value={timetableEntryCount} icon={<FiCalendar />} loading={classLoading} />
        <StatCard label="Substitutions" value={substitutions.length} icon={<FiUsers />} loading={substitutionsLoading} />
      </div>
      {pageError && (
        <div role="alert" className="rounded-card border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">
          {pageError}
          <SecondaryButton className="ml-3" onClick={setRefreshWithLoading}>Retry</SecondaryButton>
        </div>
      )}
      {isLeader && activeTabForRender === "class" && !resourcesPending && templates.length === 0 && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-[var(--color-text)]">
          <span>No period template is configured. Set up periods before building a timetable.</span>
          <SecondaryButton onClick={() => changeTab("periods")}>Go to Periods Setup</SecondaryButton>
        </div>
      )}
      {activeTabForRender === "class" && !resourcesPending && classes.length === 0 && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3 text-sm text-[var(--color-text)]">
          <span>{isLeader ? "No classes are available for this branch." : "No classes are assigned to you for this academic year."}</span>
          <Link to="/classes" className="font-semibold text-[var(--color-primary)] hover:underline">
            Go to Classes
          </Link>
        </div>
      )}
      {activeTabForRender === "class" && currentClass && !classSubjectsLoading &&
        !classSubjectsError && classSubjects.length === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-[var(--color-text)]">
            <span>Assign subjects to this class first.</span>
            <Link to="/classes" className="font-semibold text-[var(--color-primary)] hover:underline">
              Manage class subjects
            </Link>
          </div>
        )}
      <Tabs tabs={visibleTabs} value={activeTabForRender} onChange={changeTab} />

      {activeTabForRender === "class" && (
        <Card className="overflow-hidden">
          <div className="space-y-4 border-b border-[var(--color-border)] p-4 sm:p-6">
            <div>
              <h2 className="premium-heading text-section-title font-semibold text-[var(--color-text)]">Class timetable</h2>
              <p className="mt-1 text-muted-copy text-muted">{currentClass ? classLabel(currentClass) : "Choose a class to view its weekly schedule."}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Select aria-label="Select class" value={selectedClassId} onChange={(event) => {
                setClassSubjectsLoading(Boolean(event.target.value));
                setClassSubjectsError("");
                setSelectedClassId(event.target.value);
                setClassLoading(Boolean(event.target.value && selectedTemplateId));
              }}>
                <option value="">Select class</option>
                {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>)}
              </Select>
              <Select aria-label="Select period template" value={selectedTemplateId} onChange={(event) => {
                setSelectedTemplateId(event.target.value);
                setClassLoading(Boolean(selectedClassId && event.target.value));
              }}>
                {templates.map((template) => <option key={template._id} value={template._id}>{template.name}{template.isDefault ? " · Default" : ""}</option>)}
              </Select>
              <SecondaryButton
                icon={<FiCopy aria-hidden="true" />}
                disabled={!canManage || !currentClass || !selectedTemplateId || classes.length < 2}
                onClick={() => {
                  setCopySourceClassId(classes.find((schoolClass) => schoolClass._id !== selectedClassId)?._id || "");
                  setCopyDialog(true);
                }}
              >
                Copy from class
              </SecondaryButton>
              <SecondaryButton
                icon={<FiDownload aria-hidden="true" />}
                disabled={!canExport || !classSchedule}
                loading={exporting}
                onClick={() => exportPdf(
                  `Class timetable · ${classLabel(currentClass || {})}`,
                  selectedYear?.name || "",
                  classSchedule?.template,
                  classEntries,
                  classSchedule?.branding,
                )}
              >
                Export PDF
              </SecondaryButton>
            </div>
          </div>
          {resourcesPending || (classLoading && selectedClassId && selectedTemplateId) ? (
            <div className="m-4 h-64 animate-pulse rounded-control bg-[var(--color-app-bg)] sm:m-6" role="status" aria-label="Loading class timetable" />
          ) : pageError ? (
            <div className="p-6 text-center" role="alert">
              <p className="text-sm text-danger">{pageError}</p>
              <SecondaryButton className="mt-3" onClick={setRefreshWithLoading}>Retry</SecondaryButton>
            </div>
          ) : classScheduleError && selectedClassId && selectedTemplateId ? (
            <div className="p-6 text-center" role="alert">
              <p className="text-sm text-danger">{classScheduleError}</p>
              <SecondaryButton className="mt-3" onClick={setRefreshWithLoading}>Retry</SecondaryButton>
            </div>
          ) : classSubjectsError && selectedClassId ? (
            <div className="p-6 text-center" role="alert">
              <p className="text-sm text-danger">{classSubjectsError}</p>
              <SecondaryButton className="mt-3" onClick={setRefreshWithLoading}>Retry</SecondaryButton>
            </div>
          ) : classSchedule && selectedClassId && selectedTemplateId ? (
            <div className="p-4 sm:p-6">
              <TimetableGrid
                template={classSchedule.template}
                entries={classEntries}
                editable={canManage && !classSubjectsLoading && classSubjects.length > 0}
                onCellClick={openEntryDialog}
                onRemove={(entry) => setConfirmAction({ kind: "entry", item: entry })}
                selectedClass={currentClass}
              />
            </div>
          ) : (
            <div className="p-6 text-center">
              <p className="text-sm text-muted">{selectedClassId ? "No class timetable is available yet." : "Choose a class to view its weekly schedule."}</p>
              <SecondaryButton className="mt-3" onClick={setRefreshWithLoading}>Retry</SecondaryButton>
            </div>
          )}
        </Card>
      )}

      {activeTabForRender === "teacher" && (
        <div className="space-y-4">
          {isLeader && !resourcesPending && teachers.length === 0 && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-3 text-sm text-[var(--color-text)]">
              <span>No active teachers are available for this branch.</span>
              <Link to="/teachers" className="font-semibold text-[var(--color-primary)] hover:underline">
                Go to Teachers
              </Link>
            </div>
          )}
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-4 sm:p-6">
            <div className="flex min-w-[220px] flex-1 items-end gap-3">
              {isLeader && (
                <Select label="Teacher" required value={selectedTeacherId} onChange={(event) => {
                  setSelectedTeacherId(event.target.value);
                  setTeacherLoading(Boolean(event.target.value));
                }}>
                  <option value="">Select teacher</option>
                  {teachers.map((teacher) => <option key={teacher._id} value={teacher._id}>{teacher.name}</option>)}
                </Select>
              )}
              <div className="pb-2 text-sm text-muted">
                Workload: <strong className="tabular-nums text-[var(--color-text)]">{teacherSchedule?.workload || 0}</strong> periods per week
              </div>
            </div>
            <SecondaryButton
              icon={<FiDownload aria-hidden="true" />}
              disabled={!canExport || !teacherSchedule}
              loading={exporting}
              onClick={() => exportPdf(
                `Teacher timetable · ${teacherSchedule?.teacher?.name || user?.name || "Teacher"}`,
                selectedYear?.name || "",
                templateForTeacher(teacherEntries, templates),
                teacherEntries,
                teacherSchedule?.branding,
              )}
            >
              Export PDF
            </SecondaryButton>
          </div>
          {(teacherLoading || resourcesPending) && selectedTeacherId && (
            <div className="h-64 animate-pulse rounded-card border border-[var(--color-border)] bg-[var(--color-card)]" role="status" aria-label="Loading teacher timetable" />
          )}
          {(teacherScheduleError && selectedTeacherId || pageError) && (
            <div className="rounded-card border border-danger/20 bg-danger/5 p-6 text-center" role="alert">
              <p className="text-sm text-danger">{pageError || teacherScheduleError}</p>
              <SecondaryButton className="mt-3" onClick={setRefreshWithLoading}>Retry</SecondaryButton>
            </div>
          )}
          {teacherSchedule && selectedTeacherId && !teacherLoading && !resourcesPending && !pageError && (
            <TimetableGrid
              template={templateForTeacher(teacherEntries, templates)}
              entries={teacherEntries}
              teacherView
              loading={teacherLoading || resourceLoading}
            />
          )}
          {(!selectedTeacherId || (!teacherSchedule && !teacherLoading && !resourcesPending && !teacherScheduleError && !pageError)) && (
            <div className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-8 text-center text-sm text-muted">
              {selectedTeacherId ? "Select a teacher with timetable entries to see their weekly workload." : "Select a teacher to view their timetable."}
            </div>
          )}
        </div>
      )}

      {activeTabForRender === "periods" && (
        <PremiumDataTable
          permissionModule="timetable"
          columns={templateColumns}
          data={templates}
          loading={resourcesPending}
          error={pageError}
          onRetry={setRefreshWithLoading}
          title="Period templates"
          subtitle="Define working days, class periods, breaks, and the school's default template."
          searchPlaceholder="Search period templates"
          onAdd={canManage ? () => openTemplateDialog() : undefined}
          addLabel="Add template"
          rowActions={templateActions}
          emptyTitle="No period templates"
          emptyMessage="Create a period template to start building class timetables."
        />
      )}

      {activeTabForRender === "substitutions" && (
        <PremiumDataTable
          permissionModule="timetable"
          columns={substitutionColumns}
          data={substitutions}
          loading={substitutionsLoading || resourcesPending}
          error={substitutionError || pageError}
          onRetry={setRefreshWithLoading}
          title="Teacher substitutions"
          subtitle="Assign an available teacher to cover a scheduled period."
          searchPlaceholder="Search substitutions"
          filters={(
            <div className="flex flex-wrap gap-3">
              <Input aria-label="Filter by date" type="date" value={dateFilter} onChange={(event) => {
                setDateFilter(event.target.value);
                setSubstitutionsLoading(true);
              }} />
              {isLeader && (
                <Select aria-label="Filter by teacher" value={teacherFilter} onChange={(event) => {
                  setTeacherFilter(event.target.value);
                  setSubstitutionsLoading(true);
                }}>
                  <option value="">All teachers</option>
                  {teachers.map((teacher) => <option key={teacher._id} value={teacher._id}>{teacher.name}</option>)}
                </Select>
              )}
            </div>
          )}
          onAdd={canManage ? () => openSubstitutionDialog() : undefined}
          addLabel="Add substitution"
          rowActions={substitutionActions}
          emptyTitle="No substitutions"
          emptyMessage="Substitute assignments will appear here."
        />
      )}

      <FormDialog
        key={`${entryDialog}-${editingEntry?._id || "new"}`}
        visible={entryDialog}
        onHide={() => {
          setAssignedTeachersLoading(false);
          setEntryDialog(false);
        }}
        title={editingEntry ? "Edit timetable period" : "Add timetable period"}
        subtitle={entryDescription(entryForm, activeTemplate, currentClass)}
        saving={saving}
        onSubmit={saveEntry}
        footer={({ formId, close }) => (
          <div className="flex w-full items-center justify-between gap-3">
            {editingEntry ? (
              <IconButton
                icon={<FiTrash2 aria-hidden="true" />}
                aria-label="Remove timetable period"
                variant="danger"
                disabled={saving}
                onClick={() => {
                  setEntryDialog(false);
                  setConfirmAction({ kind: "entry", item: editingEntry });
                }}
              />
            ) : <span />}
            <div className="flex justify-end gap-2">
              <SecondaryButton onClick={close} disabled={saving}>Cancel</SecondaryButton>
              <PrimaryButton type="submit" form={formId} loading={saving}>
                {editingEntry ? "Save changes" : "Add period"}
              </PrimaryButton>
            </div>
          </div>
        )}
      >
        <Select label="Subject *" required value={entryForm.subjectId} onChange={(event) => {
          const subjectId = event.target.value;
          setEntryForm((current) => ({ ...current, subjectId, teacherId: "" }));
          loadAssignedTeachers(entryForm.classId, subjectId);
        }}>
          <option value="">Select subject</option>
          {classSubjectOptions.map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
        </Select>
        <Select
          label="Teacher *"
          required
          value={entryForm.teacherId}
          disabled={!entryForm.subjectId || assignedTeachersLoading}
          onChange={(event) => setEntryForm((current) => ({ ...current, teacherId: event.target.value }))}
        >
          <option value="">
            {assignedTeachersLoading
              ? "Loading assigned teachers..."
              : hasAssignedTeachers
                ? "Select assigned teacher"
                : entryForm.subjectId
                  ? assignedTeacherError || "No mapped teacher is available for this subject"
                  : "Select a subject first"}
          </option>
          {assignedTeachers.map((teacher) => (
            <option key={idString(teacher)} value={idString(teacher)}>{teacher.name || "Assigned teacher"}</option>
          ))}
        </Select>
        {entryForm.subjectId && !assignedTeachersLoading && !hasAssignedTeachers && !assignedTeacherError && (
          <p className="text-xs text-muted md:col-span-2">
            Assign subjects to this class first.{" "}
            <Link to="/classes" className="font-semibold text-[var(--color-primary)] hover:underline">
              Manage class subjects
            </Link>.
          </p>
        )}
        <Input label="Room (optional)" maxLength={80} value={entryForm.room} onChange={(event) => setEntryForm((current) => ({ ...current, room: event.target.value }))} placeholder="e.g. Science lab" />
      </FormDialog>

      <FormDialog
        key={`${templateDialog}-${editingTemplate?._id || "new"}`}
        visible={templateDialog}
        onHide={() => setTemplateDialog(false)}
        title={editingTemplate ? "Edit period template" : "Create period template"}
        subtitle="Set working days and chronological school periods."
        size="lg"
        saving={saving}
        onSubmit={saveTemplate}
      >
        <Input label="Template name *" required maxLength={80} value={templateForm.name} onChange={(event) => setTemplateForm((current) => ({ ...current, name: event.target.value }))} />
        <label className="flex items-center gap-2 text-sm font-medium text-[var(--color-text)]">
          <input type="checkbox" checked={templateForm.isDefault} onChange={(event) => setTemplateForm((current) => ({ ...current, isDefault: event.target.checked }))} />
          Set as the default template
        </label>
        <fieldset className="md:col-span-2">
          <legend className="mb-2 text-sm font-semibold text-[var(--color-text)]">Working days *</legend>
          <div className="flex flex-wrap gap-3">
            {DAYS.map((day) => (
              <label key={day} className="inline-flex items-center gap-2 text-sm text-[var(--color-text)]">
                <input
                  type="checkbox"
                  checked={templateForm.workingDays.includes(day)}
                  onChange={(event) => setTemplateForm((current) => ({
                    ...current,
                    workingDays: event.target.checked
                      ? [...current.workingDays, day]
                      : current.workingDays.filter((item) => item !== day),
                  }))}
                />
                {DAY_LABELS[day]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="space-y-3 md:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-[var(--color-text)]">Periods</h3>
            <SecondaryButton
              icon={<FiPlus aria-hidden="true" />}
              disabled={
                templateForm.periods.length >= 20 ||
                Math.max(...templateForm.periods.map((period) => period.order)) >= 20 ||
                [...templateForm.periods].sort((a, b) => a.order - b.order).slice(-1)[0]?.endTime > "23:14"
              }
              onClick={() => setTemplateForm((current) => {
                const lastPeriod = [...current.periods].sort((a, b) => a.order - b.order).pop();
                const startMinutes = lastPeriod
                  ? Number(lastPeriod.endTime.slice(0, 2)) * 60 + Number(lastPeriod.endTime.slice(3, 5))
                  : 8 * 60;
                const endMinutes = startMinutes + 45;
                const formatTime = (minutes) =>
                  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
                return {
                  ...current,
                  periods: [...current.periods, {
                    name: "",
                    startTime: formatTime(startMinutes),
                    endTime: formatTime(endMinutes),
                    type: "class",
                    order: Math.max(...current.periods.map((period) => period.order)) + 1,
                  }],
                };
              })}
            >
              Add period
            </SecondaryButton>
          </div>
          {[...templateForm.periods].sort((a, b) => a.order - b.order).map((period, index) => {
            const originalIndex = templateForm.periods.findIndex((item) => item === period);
            return (
              <div key={`${period.order}-${index}`} className="grid grid-cols-2 gap-3 rounded-control border border-[var(--color-border)] p-3 sm:grid-cols-6">
                <Input label="Order *" required type="number" min="1" max="20" value={period.order} onChange={(event) => updatePeriod(originalIndex, "order", event.target.value)} />
                <Input label="Name" maxLength={40} value={period.name} onChange={(event) => updatePeriod(originalIndex, "name", event.target.value)} placeholder="e.g. Period 1" />
                <Input label="Start *" required type="time" value={period.startTime} onChange={(event) => updatePeriod(originalIndex, "startTime", event.target.value)} />
                <Input label="End *" required type="time" value={period.endTime} onChange={(event) => updatePeriod(originalIndex, "endTime", event.target.value)} />
                <Select label="Type *" required value={period.type} onChange={(event) => updatePeriod(originalIndex, "type", event.target.value)}>
                  {Object.entries(periodTypeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
                </Select>
                <div className="flex items-end justify-end">
                  <IconButton
                    icon={<FiTrash2 aria-hidden="true" />}
                    aria-label={`Remove ${period.name || `period ${period.order}`}`}
                    variant="danger"
                    size="sm"
                    disabled={templateForm.periods.length <= 1}
                    onClick={() => setTemplateForm((current) => ({
                      ...current,
                      periods: current.periods.filter((_, periodIndex) => periodIndex !== originalIndex),
                    }))}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </FormDialog>

      <FormDialog
        visible={copyDialog}
        onHide={() => setCopyDialog(false)}
        title="Copy timetable from class"
        subtitle={`Copy periods into ${currentClass ? classLabel(currentClass) : "the selected class"}. Existing periods are counted and can be replaced after confirmation.`}
        saving={saving}
        onSubmit={copyTimetable}
        submitLabel="Copy timetable"
      >
        <Select label="Source class *" required value={copySourceClassId} onChange={(event) => setCopySourceClassId(event.target.value)}>
          <option value="">Select source class</option>
          {classes.filter((schoolClass) => schoolClass._id !== selectedClassId).map((schoolClass) => (
            <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>
          ))}
        </Select>
      </FormDialog>

      <ConfirmPopup
        visible={copyReplaceConfirm}
        onHide={() => setCopyReplaceConfirm(false)}
        header="Replace existing timetable?"
        message={`The destination has ${copyExistingCount} timetable ${copyExistingCount === 1 ? "entry" : "entries"} in this branch and academic year. Replace them with the copied timetable?`}
        acceptLabel="Replace existing"
        acceptLoading={saving}
        accept={() => copyTimetable(undefined, true)}
      />

      <FormDialog
        key={`${substitutionDialog}-${editingSubstitution?._id || "new"}`}
        visible={substitutionDialog}
        onHide={() => setSubstitutionDialog(false)}
        title={editingSubstitution ? "Edit substitution" : "Add substitution"}
        subtitle="Choose the absent teacher's period and an available substitute."
        size="md"
        saving={saving}
        onSubmit={saveSubstitution}
      >
        <Input
          label="Date *"
          required
          type="date"
          value={substitutionForm.date}
          onChange={(event) => {
            setAffectedEntries([]);
            setAffectedEntriesLoading(Boolean(absentTeacherId && event.target.value));
            setAffectedEntriesError("");
            setFreeTeachers([]);
            setFreeTeachersLoading(false);
            setFreeTeachersError("");
            setSubstitutionForm((current) => ({ ...current, date: event.target.value, entryId: "", substituteTeacherId: "" }));
          }}
        />
        <CalendarDateWarning
          date={substitutionForm.date}
          classId={affectedEntries.find((entry) => entry._id === substitutionForm.entryId)?.classId?._id ||
            affectedEntries.find((entry) => entry._id === substitutionForm.entryId)?.classId}
          purpose="The timetable substitution"
        />
        <Select label="Absent teacher *" required value={absentTeacherId} onChange={(event) => {
          setAbsentTeacherId(event.target.value);
          setAffectedEntries([]);
          setAffectedEntriesLoading(Boolean(event.target.value && substitutionForm.date));
          setAffectedEntriesError("");
          setFreeTeachers([]);
          setFreeTeachersLoading(false);
          setFreeTeachersError("");
          setSubstitutionForm((current) => ({ ...current, entryId: "", substituteTeacherId: "" }));
        }}>
          <option value="">Select teacher</option>
          {teachers.map((teacher) => <option key={teacher._id} value={teacher._id}>{teacher.name}</option>)}
        </Select>
        <Select label="Affected period *" required disabled={affectedEntriesLoading || !affectedEntries.length} value={substitutionForm.entryId} onChange={(event) => {
          setFreeTeachersLoading(Boolean(event.target.value));
          setFreeTeachers([]);
          setFreeTeachersError("");
          setFreeTeachersLoading(Boolean(event.target.value));
          setSubstitutionForm((current) => ({ ...current, entryId: event.target.value, substituteTeacherId: "" }));
        }}>
          <option value="">{affectedEntriesLoading ? "Loading affected periods..." : "Select affected period"}</option>
          {affectedEntries.map((entry) => (
            <option key={entry._id} value={entry._id}>
              {classLabel(entry.classId || {})} · {entry.subjectId?.name} · Period {entry.periodOrder}
            </option>
          ))}
        </Select>
        {affectedEntriesError && <p role="alert" className="text-sm text-danger">{affectedEntriesError}</p>}
        {!affectedEntriesLoading && !affectedEntriesError && absentTeacherId && substitutionForm.date && !affectedEntries.length && (
          <p role="status" className="text-sm text-muted">No timetable periods are scheduled for this teacher on the selected date.</p>
        )}
        {substitutionForm.entryId && (
          <div className="rounded-control bg-[var(--color-app-bg)] p-3 text-sm text-muted">
            {affectedEntries.find((entry) => entry._id === substitutionForm.entryId)?.subjectId?.name || "Class period"} · Period {affectedEntries.find((entry) => entry._id === substitutionForm.entryId)?.periodOrder}
          </div>
        )}
        <Select label="Free substitute *" required disabled={!substitutionForm.entryId || freeTeachersLoading} value={substitutionForm.substituteTeacherId} onChange={(event) => setSubstitutionForm((current) => ({ ...current, substituteTeacherId: event.target.value }))}>
          <option value="">{freeTeachersLoading ? "Checking availability..." : "Select free teacher"}</option>
          {freeTeachers.map((teacher) => <option key={teacher._id} value={teacher._id}>{teacher.name}</option>)}
        </Select>
        {freeTeachersError && <p role="alert" className="text-sm text-danger">{freeTeachersError}</p>}
        {!freeTeachersLoading && !freeTeachersError && substitutionForm.entryId && !freeTeachers.length && (
          <p role="status" className="text-sm text-muted">No free teachers are available for this period.</p>
        )}
        <Input label="Reason (optional)" maxLength={500} value={substitutionForm.reason} onChange={(event) => setSubstitutionForm((current) => ({ ...current, reason: event.target.value }))} placeholder="Add a short note" />
      </FormDialog>

      <ConfirmPopup
        visible={Boolean(confirmAction)}
        onHide={() => setConfirmAction(null)}
        header={confirmAction?.kind === "entry" ? "Remove timetable period?" : confirmAction?.kind === "template" ? `Delete ${confirmAction.item?.name}?` : "Delete substitution?"}
        message={confirmAction?.kind === "entry"
          ? "This removes the class period from the weekly timetable."
          : confirmAction?.kind === "template"
            ? "Templates referenced by timetable entries cannot be deleted."
            : "This removes the substitute assignment for that date."}
        acceptLabel="Confirm"
        accept={async () => {
          if (!confirmAction) return;
          if (confirmAction.kind === "entry") await removeEntry(confirmAction.item);
          if (confirmAction.kind === "template") await removeTemplate(confirmAction.item);
          if (confirmAction.kind === "substitution") await removeSubstitution(confirmAction.item);
          setConfirmAction(null);
          if (confirmAction.kind === "entry") setEntryDialog(false);
        }}
      />
    </section>
  );
}

function TimetableGrid({ template, entries, editable = false, onCellClick, onRemove, teacherView = false, loading = false, selectedClass }) {
  if (loading) {
    return <div className="h-64 animate-pulse rounded-card border border-[var(--color-border)] bg-[var(--color-card)]" role="status" aria-label="Loading timetable" />;
  }
  if (!template) {
    return <div className="rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-8 text-center text-sm text-muted">No period template is configured.</div>;
  }
  const days = DAYS.filter((day) => template.workingDays.includes(day));
  const periods = [...template.periods].sort((a, b) => a.order - b.order);
  const findEntry = (day, order) => entries.find((entry) => entry.day === day && entry.periodOrder === order);
  return (
    <div className="overflow-x-auto rounded-card border border-[var(--color-border)] bg-[var(--color-card)]">
      <table className="min-w-[900px] w-full border-collapse text-left text-sm">
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-20 min-w-36 border-b border-r border-[var(--color-border)] bg-[var(--color-app-bg)] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted">Period</th>
            {days.map((day) => (
              <th key={day} scope="col" className="min-w-36 border-b border-[var(--color-border)] bg-[var(--color-app-bg)] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted">{DAY_LABELS[day]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((period) => {
            const isNonClass = period.type !== "class";
            return (
              <tr key={period.order} className={isNonClass ? "bg-[var(--color-app-bg)]/70" : ""}>
                <th scope="row" className={`sticky left-0 z-10 min-w-36 border-b border-r border-[var(--color-border)] px-4 py-3 align-top ${isNonClass ? "bg-[var(--color-app-bg)]" : "bg-[var(--color-card)]"}`}>
                  <p className="font-semibold text-[var(--color-text)]">{period.name || `Period ${period.order}`}</p>
                  <p className="mt-1 text-xs tabular-nums text-muted">{period.startTime} – {period.endTime}</p>
                  {isNonClass && <StatusBadge tone="neutral">{periodTypeLabels[period.type] || period.type}</StatusBadge>}
                </th>
                {days.map((day) => {
                  const entry = findEntry(day, period.order);
                  return (
                    <td key={day} className={`border-b border-[var(--color-border)] p-2 align-top ${isNonClass ? "bg-[var(--color-app-bg)]/70" : ""}`}>
                      {isNonClass ? (
                        <div className="flex min-h-[72px] items-center justify-center text-xs font-medium text-muted">{period.name || periodTypeLabels[period.type]}</div>
                      ) : entry ? (
                        <div className="min-h-[72px] rounded-control border border-[var(--color-border)] bg-[var(--color-card)] p-2.5">
                          <p className="font-semibold text-[var(--color-text)]">{entry.subjectId?.name || "Subject"}</p>
                          <p className="mt-1 text-xs text-muted">{teacherView ? classLabel(entry.classId || {}) : entry.teacherId?.name || "Teacher"}</p>
                          {entry.room && <p className="mt-1 text-xs text-muted">Room {entry.room}</p>}
                          {entry.isSubstitution && <StatusBadge tone="warning">Substitution</StatusBadge>}
                          {editable && (
                            <div className="mt-2 flex justify-end gap-2">
                              <IconButton icon={<FiCalendar aria-hidden="true" />} aria-label={`Edit ${entry.subjectId?.name || "period"} on ${DAY_LABELS[day]}`} variant="primary" size="sm" onClick={() => onCellClick(day, period, entry)} />
                              <IconButton icon={<FiPlus className="rotate-45" aria-hidden="true" />} aria-label={`Remove ${entry.subjectId?.name || "period"} on ${DAY_LABELS[day]}`} variant="danger" size="sm" onClick={() => onRemove(entry)} />
                            </div>
                          )}
                        </div>
                      ) : editable ? (
                        <button
                          type="button"
                          className="flex min-h-[72px] w-full items-center justify-center gap-1 rounded-control border border-dashed border-[var(--color-border)] text-sm font-medium text-muted transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
                          onClick={() => onCellClick(day, period)}
                          aria-label={`Add class period for ${DAY_LABELS[day]} ${period.name || period.order}${selectedClass ? `, ${classLabel(selectedClass)}` : ""}`}
                        >
                          <FiPlus aria-hidden="true" /> Add
                        </button>
                      ) : (
                        <div className="min-h-[72px]" aria-label="No class scheduled" />
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function templateForTeacher(entries, templates) {
  const templatesUsed = new Map();
  entries.forEach((entry) => {
    if (entry.templateId?._id) templatesUsed.set(entry.templateId._id, entry.templateId);
  });
  if (!templatesUsed.size) {
    return templates.find((template) => template.isDefault) || templates[0];
  }
  const mergedPeriods = new Map();
  const mergedDays = new Set();
  for (const template of templatesUsed.values()) {
    template.workingDays?.forEach((day) => mergedDays.add(day));
    template.periods?.forEach((period) => {
      if (!mergedPeriods.has(period.order)) mergedPeriods.set(period.order, period);
    });
  }
  const firstTemplate = templatesUsed.values().next().value;
  return {
    ...firstTemplate,
    workingDays: DAYS.filter((day) => mergedDays.has(day)),
    periods: [...mergedPeriods.values()].sort((left, right) => left.order - right.order),
  };
}

function entryDescription(form, template, schoolClass) {
  const period = template?.periods?.find((item) => item.order === Number(form.periodOrder));
  return `${schoolClass ? classLabel(schoolClass) : "Class"} · ${DAY_LABELS[form.day] || ""} · ${period?.name || `Period ${form.periodOrder}`} (${period?.startTime || ""}–${period?.endTime || ""})`;
}
