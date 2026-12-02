import { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { FiBookOpen, FiGrid, FiLayers, FiPlus, FiUsers } from "react-icons/fi";
import API from "../services/api";
import FormDialog from "../components/UI/FormDialog";
import Input from "../components/UI/Input";
import PageHeader from "../components/UI/PageHeader";
import PremiumCard from "../components/UI/PremiumCard";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import Select from "../components/UI/Select";
import StatCard from "../components/UI/StatCard";
import { DateCell, PersonCell, StatusBadge } from "../components/UI/tableTemplates";
import { notify } from "../utils/toast.jsx";
import { usePermission } from "../features/auth/permissions";

const EMPTY_FORM = {
  title: "",
  description: "",
  teacherId: "",
  classId: "",
  subjectId: "",
};
const classLabel = (schoolClass) =>
  schoolClass ? `${schoolClass.className} - ${schoolClass.section}` : "Class unavailable";
const optionData = (response) =>
  Array.isArray(response?.data?.data) ? response.data.data : [];

export default function AssignmentPage() {
  const user = useSelector((state) => state.auth.user);
  const isAdmin = user?.role === "admin";
  const canCreateAssignments = usePermission("assignments", "create");
  const canEditAssignments = usePermission("assignments", "edit");
  const canEditClasses = usePermission("classes", "edit");
  const [assignments, setAssignments] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [teacherFilter, setTeacherFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [optionsRefresh, setOptionsRefresh] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [editAssignment, setEditAssignment] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [optionsError, setOptionsError] = useState("");
  const [savingAssignment, setSavingAssignment] = useState(false);
  const [classworkOpen, setClassworkOpen] = useState(false);
  const [classworkSaving, setClassworkSaving] = useState(false);
  const [classworkForm, setClassworkForm] = useState({
    title: "",
    description: "",
    classId: "",
    subjectId: "",
    dueDate: "",
  });

  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedTeacherId, setSelectedTeacherId] = useState("");
  const [classTeacherFilter, setClassTeacherFilter] = useState("");
  const [savingClassTeacher, setSavingClassTeacher] = useState(false);

  useEffect(() => {
    let active = true;
    const requests = [
      API.get("/classes", { params: { page: 1, limit: 100 } }),
      API.get("/subjects", { params: { limit: 100 } }),
    ];
    if (isAdmin && (canCreateAssignments || canEditAssignments || canEditClasses)) {
      requests.push(API.get("/teachers", { params: { page: 1, limit: 100, status: "active" } }));
    }

    Promise.all(requests)
      .then(([classResponse, subjectResponse, teacherResponse]) => {
        if (!active) return;
        setClasses(optionData(classResponse));
        setSubjects(optionData(subjectResponse));
        if (teacherResponse) setTeachers(optionData(teacherResponse));
        setOptionsError("");
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.message || "Failed to load assignment options";
        setOptionsError(message);
        notify.error(message);
      })
      .finally(() => {
        if (active) setOptionsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isAdmin, canCreateAssignments, canEditAssignments, canEditClasses, optionsRefresh]);

  useEffect(() => {
    let active = true;
    API.get("/assignments", { params: { page: 1, limit: 100 } })
      .then((response) => {
        if (!active) return;
        setAssignments(optionData(response));
        setPageError("");
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.message || "Failed to load teacher assignments";
        setPageError(message);
        notify.error(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refresh]);

  const filteredAssignments = useMemo(
    () =>
      assignments.filter((assignment) => {
        if (teacherFilter && assignment.teacherId?._id !== teacherFilter) return false;
        if (classFilter && assignment.classId?._id !== classFilter) return false;
        if (subjectFilter && assignment.subjectId?._id !== subjectFilter) return false;
        return true;
      }),
    [assignments, classFilter, subjectFilter, teacherFilter],
  );

  const stats = useMemo(() => ({
    allocations: assignments.length,
    teachers: new Set(assignments.map((item) => item.teacherId?._id).filter(Boolean)).size,
    classes: new Set(assignments.map((item) => item.classId?._id).filter(Boolean)).size,
    subjects: new Set(assignments.map((item) => item.subjectId?._id).filter(Boolean)).size,
  }), [assignments]);

  const filteredClasses = useMemo(
    () =>
      classes.filter((schoolClass) => {
        if (classTeacherFilter === "unassigned") return !schoolClass.classTeacherId;
        if (classTeacherFilter) return schoolClass.classTeacherId?._id === classTeacherFilter;
        return true;
      }),
    [classes, classTeacherFilter],
  );

  const assignmentColumns = useMemo(() => [
    {
      field: "teacherId.name",
      header: "Teacher",
      body: (assignment) => (
        <PersonCell
          name={assignment.teacherId?.name || "Teacher"}
          subtext={
            assignment.teacherId?.email ||
            assignment.teacherId?.teacherProfile?.employeeId
          }
        />
      ),
      style: { minWidth: "15rem" },
    },
    {
      field: "classId.className",
      header: "Class",
      body: (assignment) => (
        <StatusBadge status={classLabel(assignment.classId)} />
      ),
      style: { minWidth: "11rem" },
    },
    {
      field: "subjectId.name",
      header: "Subject",
      body: (assignment) => (
        <StatusBadge status={assignment.subjectId?.name || "Subject unavailable"} />
      ),
      style: { minWidth: "11rem" },
    },
    {
      field: "title",
      header: "Title / Notes",
      body: (assignment) => {
        const title = assignment.title || "Subject teaching assignment";
        const description = assignment.description || "";
        return (
          <div
            className="max-w-sm min-w-0"
            title={[title, description].filter(Boolean).join("\n")}
          >
            <p className="truncate text-table-cell font-medium text-[var(--color-text)]">{title}</p>
            <p className="mt-0.5 truncate text-muted-copy text-muted">
              {description || "No notes"}
            </p>
          </div>
        );
      },
      style: { minWidth: "16rem" },
    },
    {
      field: "createdAt",
      header: "Created",
      body: (assignment) => <DateCell value={assignment.createdAt} />,
      style: { minWidth: "10rem" },
    },
  ], []);

  const classTeacherColumns = useMemo(() => [
    {
      field: "className",
      header: "Class",
      body: (schoolClass) => (
        <StatusBadge status={classLabel(schoolClass)} />
      ),
      style: { minWidth: "11rem" },
    },
    {
      field: "classTeacherId.name",
      header: "Class teacher",
      body: (schoolClass) => (
        <PersonCell
          name={schoolClass.classTeacherId?.name || "Not assigned"}
          subtext={schoolClass.classTeacherId?.email}
        />
      ),
      style: { minWidth: "15rem" },
    },
    {
      field: "classTeacherId.teacherProfile.employeeId",
      header: "Employee ID",
      body: (schoolClass) =>
        schoolClass.classTeacherId?.teacherProfile?.employeeId || "—",
      style: { minWidth: "9rem" },
    },
    {
      field: "classTeacherId",
      header: "Status",
      sortable: false,
      body: (schoolClass) => (
        <StatusBadge status={schoolClass.classTeacherId ? "Assigned" : "Unassigned"} />
      ),
      style: { minWidth: "9rem" },
    },
  ], []);

  const resetFilters = () => {
    setSearch("");
    setTeacherFilter("");
    setClassFilter("");
    setSubjectFilter("");
  };

  const openCreateDialog = () => {
    setEditAssignment(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEditDialog = (assignment) => {
    setEditAssignment(assignment);
    setForm({
      title: assignment.title || "",
      description: assignment.description || "",
      teacherId: assignment.teacherId?._id || "",
      classId: assignment.classId?._id || "",
      subjectId: assignment.subjectId?._id || "",
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const closeDialog = () => {
    setModalOpen(false);
    setEditAssignment(null);
    setFormErrors({});
  };

  const updateFormField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setFormErrors((current) => ({ ...current, [field]: "" }));
  };

  const handleAssignmentSubmit = async () => {
    const nextErrors = {};
    if (!form.title.trim()) nextErrors.title = "Enter a title.";
    if (form.title.trim().length > 120) nextErrors.title = "Title must be 120 characters or fewer.";
    if (form.description.length > 1000) nextErrors.description = "Description must be 1,000 characters or fewer.";
    if (!form.teacherId) nextErrors.teacherId = "Select a teacher.";
    if (!form.classId) nextErrors.classId = "Select a class.";
    if (!form.subjectId) nextErrors.subjectId = "Select a subject.";
    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length) return false;

    const payload = {
      teacherId: form.teacherId,
      classId: form.classId,
      subjectId: form.subjectId,
      title: form.title.trim(),
      description: form.description.trim(),
    };

    setSavingAssignment(true);
    try {
      await notify.promise(
        editAssignment
          ? API.put(`/assignments/${editAssignment._id}`, payload)
          : API.post("/assignments", {
            teacherId: payload.teacherId,
            allocations: [{ classId: payload.classId, subjectId: payload.subjectId }],
            title: payload.title,
            description: payload.description,
          }),
        {
          loading: "Saving assignment...",
          success: (result) => result.data.emailSent === false
            ? { type: "warning", message: result.data.message || "Assignment saved, but the teacher could not be notified." }
            : result.data.message || "Teacher assignment saved",
          error: (requestError) => requestError.response?.data?.message ||
            `Unable to ${editAssignment ? "update" : "save"} teacher assignment`,
        },
      );

      setModalOpen(false);
      setEditAssignment(null);
      setLoading(true);
      setRefresh((value) => value + 1);
      return true;
    } catch (error) {
      notify.error(
        error.response?.data?.message ||
          `Unable to ${editAssignment ? "update" : "save"} teacher assignment`,
      );
      return false;
    } finally {
      setSavingAssignment(false);
    }
  };

  const handleClassworkSubmit = async () => {
    if (!classworkForm.title.trim() || !classworkForm.classId || !classworkForm.subjectId || !classworkForm.dueDate) {
      notify.warning("Enter a title, class, subject, and due date");
      return false;
    }
    setClassworkSaving(true);
    try {
      await notify.promise(
        API.post("/portal/assignments", {
          ...classworkForm,
          title: classworkForm.title.trim(),
          description: classworkForm.description.trim(),
        }),
        {
          loading: "Publishing classwork...",
          success: "Classwork published to the student portal",
          error: (requestError) => requestError.response?.data?.message || "Unable to publish classwork",
        },
      );
      setClassworkOpen(false);
      setClassworkForm({ title: "", description: "", classId: "", subjectId: "", dueDate: "" });
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to publish classwork");
      return false;
    } finally {
      setClassworkSaving(false);
    }
  };

  const handleDelete = async (assignment) => {
    try {
      await notify.promise(
        API.delete(`/assignments/${assignment._id}`),
        {
          loading: "Deleting assignment...",
          success: "Teacher assignment removed",
          error: (requestError) => requestError.response?.data?.message || "Unable to remove teacher assignment",
        },
      );
      setLoading(true);
      setRefresh((value) => value + 1);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to remove teacher assignment");
    }
  };

  const updateClassTeacher = async (classId, teacherId) => {
    const response = await API.patch(`/classes/${classId}/class-teacher`, {
      teacherId: teacherId || null,
    });
    setClasses((current) =>
      current.map((schoolClass) =>
        schoolClass._id === classId ? response.data.data : schoolClass,
      ),
    );
    return response.data.data;
  };

  const handleClassTeacherSave = async (event) => {
    event.preventDefault();
    if (!selectedClassId) {
      notify.warning("Select a class");
      return;
    }
    setSavingClassTeacher(true);
    try {
      await notify.promise(
        updateClassTeacher(selectedClassId, selectedTeacherId),
        {
          loading: "Updating class teacher...",
          success: selectedTeacherId
            ? "Class teacher assignment saved"
            : "Class teacher assignment removed",
          error: (requestError) => requestError.response?.data?.message || "Unable to update class teacher",
        },
      );
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to update class teacher");
    } finally {
      setSavingClassTeacher(false);
    }
  };

  const editClassTeacher = (schoolClass) => {
    setSelectedClassId(schoolClass._id);
    setSelectedTeacherId(schoolClass.classTeacherId?._id || "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const removeClassTeacher = async (schoolClass) => {
    if (!schoolClass.classTeacherId) return;
    try {
      await notify.promise(
        updateClassTeacher(schoolClass._id, ""),
        {
          loading: "Removing class teacher...",
          success: (updatedClass) => `Class teacher removed from ${classLabel(updatedClass)}`,
          error: (requestError) => requestError.response?.data?.message || "Unable to remove class teacher",
        },
      );
      if (selectedClassId === schoolClass._id) setSelectedTeacherId("");
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to remove class teacher");
    }
  };

  const handleClassChange = (classId) => {
    setSelectedClassId(classId);
    const schoolClass = classes.find((item) => item._id === classId);
    setSelectedTeacherId(schoolClass?.classTeacherId?._id || "");
  };

  const selectedClass = classes.find((schoolClass) => schoolClass._id === selectedClassId);
  const assignmentFilters = (
    <>
      {isAdmin && (
        <div className="w-full sm:w-44">
          <Select
            name="assignment-teacher-filter"
            aria-label="Filter by teacher"
            value={teacherFilter}
            disabled={optionsLoading}
            onChange={(event) => setTeacherFilter(event.target.value)}
          >
            <option value="">All teachers</option>
            {teachers.map((teacher) => (
              <option key={teacher._id} value={teacher._id}>{teacher.name}</option>
            ))}
          </Select>
        </div>
      )}
      <div className="w-full sm:w-40">
        <Select
          name="assignment-class-filter"
          aria-label="Filter by class"
          value={classFilter}
          disabled={optionsLoading}
          onChange={(event) => setClassFilter(event.target.value)}
        >
          <option value="">All classes</option>
          {classes.map((schoolClass) => (
            <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>
          ))}
        </Select>
      </div>
      <div className="w-full sm:w-40">
        <Select
          name="assignment-subject-filter"
          aria-label="Filter by subject"
          value={subjectFilter}
          disabled={optionsLoading}
          onChange={(event) => setSubjectFilter(event.target.value)}
        >
          <option value="">All subjects</option>
          {subjects.map((subject) => (
            <option key={subject._id} value={subject._id}>{subject.name}</option>
          ))}
        </Select>
      </div>
      {(search || teacherFilter || classFilter || subjectFilter) && (
        <SecondaryButton onClick={resetFilters}>Reset</SecondaryButton>
      )}
    </>
  );

  const classTeacherFilters = (
    <div className="w-full sm:w-56">
      <Select
        name="class-teacher-filter"
        aria-label="Filter class teacher assignments"
        value={classTeacherFilter}
        disabled={optionsLoading}
        onChange={(event) => setClassTeacherFilter(event.target.value)}
      >
        <option value="">All class teachers</option>
        <option value="unassigned">Unassigned</option>
        {teachers.map((teacher) => (
          <option key={teacher._id} value={teacher._id}>{teacher.name}</option>
        ))}
      </Select>
    </div>
  );

  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Teacher Assignments"
        subtitle="Allocate teachers to classes and subjects."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Teacher Assignments"]}
        actions={canCreateAssignments && (
          <>
            <PrimaryButton
              onClick={() => setClassworkOpen(true)}
              icon={<FiPlus aria-hidden="true" />}
              disabled={optionsLoading || Boolean(optionsError)}
            >
              Add Classwork
            </PrimaryButton>
            {isAdmin && <PrimaryButton
                onClick={openCreateDialog}
                icon={<FiPlus aria-hidden="true" />}
                disabled={optionsLoading || Boolean(optionsError)}
              >
                Assign Teacher
              </PrimaryButton>}
          </>
        )}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total allocations"
          value={loading ? "—" : stats.allocations}
          icon={<FiLayers />}
        />
        <StatCard
          label="Teachers assigned"
          value={loading ? "—" : stats.teachers}
          icon={<FiUsers />}
        />
        <StatCard
          label="Classes covered"
          value={loading ? "—" : stats.classes}
          icon={<FiGrid />}
        />
        <StatCard
          label="Subjects covered"
          value={loading ? "—" : stats.subjects}
          icon={<FiBookOpen />}
        />
      </div>

      {optionsError && (
        <PremiumCard className="!p-4">
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--color-text)]">{optionsError}</p>
            <SecondaryButton
              onClick={() => {
                setOptionsLoading(true);
                setOptionsError("");
                setOptionsRefresh((value) => value + 1);
              }}
            >
              Retry loading options
            </SecondaryButton>
          </div>
        </PremiumCard>
      )}

      <PremiumDataTable
        permissionModule="assignments"
        columns={assignmentColumns}
        data={filteredAssignments}
        loading={loading}
        error={pageError}
        onRetry={() => {
          setPageError("");
          setLoading(true);
          setRefresh((value) => value + 1);
        }}
        title="Teacher to class and subject"
        subtitle="Search and filter the loaded teacher allocations."
        searchPlaceholder="Search teacher, class, subject, or title..."
        searchValue={search}
        onSearchChange={setSearch}
        filters={assignmentFilters}
        rowActions={isAdmin ? {
          edit: openEditDialog,
          delete: handleDelete,
          getLabel: (assignment) => assignment.title || "teacher assignment",
        } : undefined}
        emptyTitle="No teacher assignments"
        emptyMessage="No allocations match your search and filters."
        rows={10}
        rowsPerPageOptions={[10, 25, 50]}
        globalFilterFields={[
          "title",
          "description",
          "teacherId.name",
          "teacherId.email",
          "classId.className",
          "classId.section",
          "subjectId.name",
        ]}
      />

      {isAdmin && canEditClasses && (
        <PremiumCard>
          <div className="mb-5">
            <h2 className="premium-heading text-section-title font-semibold text-[var(--color-text)]">
              Class teacher assignments
            </h2>
            <p className="mt-1 text-muted-copy text-muted">Assign one teacher to each class.</p>
          </div>
          {!optionsError && (
            <>
              <form
                onSubmit={handleClassTeacherSave}
                className="mb-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
              >
                <Select
                  label="Class"
                  name="class-teacher-class"
                  value={selectedClassId}
                  disabled={optionsLoading}
                  onChange={(event) => handleClassChange(event.target.value)}
                >
                  <option value="">Select class</option>
                  {classes.map((schoolClass) => (
                    <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>
                  ))}
                </Select>
                <Select
                  label="Class teacher"
                  name="class-teacher-teacher"
                  value={selectedTeacherId}
                  disabled={optionsLoading}
                  onChange={(event) => setSelectedTeacherId(event.target.value)}
                >
                  <option value="">No class teacher</option>
                  {teachers.map((teacher) => (
                    <option key={teacher._id} value={teacher._id}>{teacher.name}</option>
                  ))}
                </Select>
                <PrimaryButton
                  type="submit"
                  disabled={!selectedClassId || savingClassTeacher || optionsLoading}
                  loading={savingClassTeacher}
                >
                  {selectedClass?.classTeacherId ? "Update" : "Assign"}
                </PrimaryButton>
              </form>

              <PremiumDataTable
                permissionModule="classes"
                key={classTeacherFilter}
                columns={classTeacherColumns}
                data={filteredClasses}
                loading={optionsLoading}
                title="Class directory"
                subtitle="Review and update class teacher assignments."
                searchPlaceholder="Search classes..."
                filters={classTeacherFilters}
                rowActions={{
                  edit: editClassTeacher,
                  delete: removeClassTeacher,
                  permissionActions: { delete: "edit" },
                  getLabel: classLabel,
                }}
                emptyTitle="No classes match"
                emptyMessage="Try another class teacher filter."
                rows={8}
                rowsPerPageOptions={[8]}
                globalFilterFields={[
                  "className",
                  "section",
                  "classTeacherId.name",
                  "classTeacherId.email",
                  "classTeacherId.teacherProfile.employeeId",
                ]}
              />
            </>
          )}
        </PremiumCard>
      )}

      {isAdmin && (canCreateAssignments || canEditAssignments) && (
        <FormDialog
          visible={modalOpen}
          onHide={closeDialog}
          title={editAssignment ? "Edit teacher assignment" : "Assign teacher"}
          onSubmit={handleAssignmentSubmit}
          saving={savingAssignment}
          submitLabel={editAssignment ? "Save changes" : "Assign teacher"}
          className="sm:max-w-3xl"
        >
          <div className="sm:col-span-2">
            <Input
              label="Title *"
              name="assignment-title"
              value={form.title}
              maxLength={120}
              required
              error={formErrors.title}
              hint="Use a short name to identify this teaching allocation."
              onChange={(event) => updateFormField("title", event.target.value)}
            />
          </div>
          <Select
            label="Teacher *"
            name="assignment-teacher"
            value={form.teacherId}
            required
            disabled={optionsLoading}
            error={formErrors.teacherId}
            onChange={(event) => updateFormField("teacherId", event.target.value)}
          >
            <option value="">Select teacher</option>
            {teachers.map((teacher) => (
              <option key={teacher._id} value={teacher._id}>
                {teacher.name} · {teacher.teacherProfile?.employeeId || teacher.email}
              </option>
            ))}
          </Select>
          <Select
            label="Class *"
            name="assignment-class"
            value={form.classId}
            required
            disabled={optionsLoading}
            error={formErrors.classId}
            onChange={(event) => updateFormField("classId", event.target.value)}
          >
            <option value="">Select class</option>
            {classes.map((schoolClass) => (
              <option key={schoolClass._id} value={schoolClass._id}>
                {classLabel(schoolClass)}
              </option>
            ))}
          </Select>
          <Select
            label="Subject *"
            name="assignment-subject"
            value={form.subjectId}
            required
            disabled={optionsLoading}
            error={formErrors.subjectId}
            onChange={(event) => updateFormField("subjectId", event.target.value)}
          >
            <option value="">Select subject</option>
            {subjects.map((subject) => (
              <option key={subject._id} value={subject._id}>{subject.name}</option>
            ))}
          </Select>
          <label className="premium-field block md:col-span-2" htmlFor="assignment-description">
            <span className="premium-field-label mb-1.5 block">Description</span>
            <textarea
              id="assignment-description"
              name="assignment-description"
              value={form.description}
              maxLength={1000}
              rows={4}
              aria-invalid={Boolean(formErrors.description)}
              aria-describedby={formErrors.description ? "assignment-description-error" : undefined}
              className="premium-form-control mt-1.5 w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm"
              placeholder="Add optional notes for this allocation"
              onChange={(event) => updateFormField("description", event.target.value)}
            />
            {formErrors.description && (
              <span id="assignment-description-error" className="premium-field-error mt-1.5 block">
                {formErrors.description}
              </span>
            )}
          </label>
        </FormDialog>
      )}
      {canCreateAssignments && (
        <FormDialog
          visible={classworkOpen}
          onHide={() => setClassworkOpen(false)}
          title="Add classwork"
          subtitle="Publish an assignment with a due date to a class portal."
          onSubmit={handleClassworkSubmit}
          saving={classworkSaving}
          submitLabel="Publish classwork"
          className="sm:max-w-3xl"
        >
          <div className="sm:col-span-2">
            <Input
              label="Title *"
              name="classwork-title"
              maxLength={160}
              required
              value={classworkForm.title}
              onChange={(event) => setClassworkForm((current) => ({ ...current, title: event.target.value }))}
            />
          </div>
          <Select
            label="Class *"
            name="classwork-class"
            required
            value={classworkForm.classId}
            disabled={optionsLoading}
            onChange={(event) => setClassworkForm((current) => ({ ...current, classId: event.target.value, subjectId: "" }))}
          >
            <option value="">Select class</option>
            {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>)}
          </Select>
          <Select
            label="Subject *"
            name="classwork-subject"
            required
            value={classworkForm.subjectId}
            disabled={!classworkForm.classId || optionsLoading}
            onChange={(event) => setClassworkForm((current) => ({ ...current, subjectId: event.target.value }))}
          >
            <option value="">Select subject</option>
            {subjects.map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
          </Select>
          <Input
            label="Due date *"
            name="classwork-due-date"
            type="date"
            required
            value={classworkForm.dueDate}
            onChange={(event) => setClassworkForm((current) => ({ ...current, dueDate: event.target.value }))}
          />
          <label className="premium-field block md:col-span-2" htmlFor="classwork-description">
            <span className="premium-field-label mb-1.5 block">Instructions</span>
            <textarea
              id="classwork-description"
              value={classworkForm.description}
              maxLength={4000}
              rows={4}
              className="premium-form-control mt-1.5 w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm"
              onChange={(event) => setClassworkForm((current) => ({ ...current, description: event.target.value }))}
            />
          </label>
        </FormDialog>
      )}
    </section>
  );
}
