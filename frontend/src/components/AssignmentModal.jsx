import { useState } from "react";
import { FiPlus, FiTrash2 } from "react-icons/fi";
import FormDialog from "./UI/FormDialog";
import IconButton from "./UI/IconButton";
import SecondaryButton from "./UI/SecondaryButton";
import Select from "./UI/Select";

const EMPTY_ALLOCATION = { classId: "", subjectId: "" };

export default function AssignmentModal({
  visible,
  onHide,
  onSubmit,
  teachers = [],
  classes = [],
  subjects = [],
  assignment,
}) {
  const [teacherId, setTeacherId] = useState(assignment?.teacherId?._id || "");
  const [allocations, setAllocations] = useState([
    assignment
      ? { classId: assignment.classId?._id || "", subjectId: assignment.subjectId?._id || "" }
      : { ...EMPTY_ALLOCATION },
  ]);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});

  const updateAllocation = (index, field, value) => {
    setAllocations((current) =>
      current.map((allocation, itemIndex) =>
        itemIndex === index
          ? {
              ...allocation,
              [field]: value,
              ...(field === "classId" ? { subjectId: "" } : {}),
            }
          : allocation,
      ),
    );
    setErrors((current) => ({ ...current, [`${field}-${index}`]: "" }));
  };

  const handleSubmit = async () => {
    const nextErrors = {};
    if (!teacherId) nextErrors.teacherId = "Select a teacher.";
    allocations.forEach((allocation, index) => {
      if (!allocation.classId) nextErrors[`classId-${index}`] = "Select a class.";
      if (!allocation.subjectId) nextErrors[`subjectId-${index}`] = "Select a subject.";
    });

    const keys = allocations.map(({ classId, subjectId }) => `${classId}:${subjectId}`);
    if (new Set(keys).size !== keys.length) {
      nextErrors.allocations = "Remove duplicate class and subject allocations.";
    }

    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return false;

    setSaving(true);
    try {
      const saved = await onSubmit({
        teacherId,
        allocations,
        ...(assignment && {
          classId: allocations[0].classId,
          subjectId: allocations[0].subjectId,
          title: assignment.title,
          description: assignment.description || "",
        }),
      });
      if (saved) setErrors({});
      return saved === true;
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      visible={visible}
      onHide={onHide}
      title={assignment ? "Edit subject assignment" : "Assign teaching subjects"}
      onSubmit={handleSubmit}
      saving={saving}
      submitLabel={assignment ? "Save changes" : "Save assignments"}
      className="sm:max-w-3xl"
    >
      <div className="sm:col-span-2">
        <Select
          label="Teacher"
          name="assignment-teacher"
          value={teacherId}
          error={errors.teacherId}
          onChange={(event) => {
            setTeacherId(event.target.value);
            setErrors((current) => ({ ...current, teacherId: "" }));
          }}
        >
          <option value="">Select teacher</option>
          {teachers.map((teacher) => (
            <option key={teacher._id} value={teacher._id}>
              {teacher.name} · {teacher.teacherProfile?.employeeId || teacher.email}
            </option>
          ))}
        </Select>
      </div>

      <div className="space-y-3 sm:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-text)]">Classes and subjects</h3>
            <p className="mt-1 text-xs text-muted">Choose each class and subject this teacher will cover.</p>
          </div>
          {!assignment && (
            <SecondaryButton
              onClick={() => setAllocations((current) => [...current, { ...EMPTY_ALLOCATION }])}
              disabled={allocations.length >= 30}
              icon={<FiPlus aria-hidden="true" />}
            >
              Add allocation
            </SecondaryButton>
          )}
        </div>

        {allocations.map((allocation, index) => (
          <div
            key={index}
            className="grid gap-3 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-app-bg)] p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <Select
              label={`Class ${index + 1}`}
              name={`assignment-class-${index}`}
              value={allocation.classId}
              error={errors[`classId-${index}`]}
              onChange={(event) => updateAllocation(index, "classId", event.target.value)}
            >
              <option value="">Select class</option>
              {classes.map((schoolClass) => (
                <option key={schoolClass._id} value={schoolClass._id}>
                  {schoolClass.className} · Section {schoolClass.section}
                </option>
              ))}
            </Select>
            <Select
              label={`Subject ${index + 1}`}
              name={`assignment-subject-${index}`}
              value={allocation.subjectId}
              error={errors[`subjectId-${index}`]}
              onChange={(event) => updateAllocation(index, "subjectId", event.target.value)}
            >
              <option value="">Select subject</option>
              {subjects.map((subject) => (
                <option key={subject._id} value={subject._id}>{subject.name}</option>
              ))}
            </Select>
            {!assignment && (
              <IconButton
                icon={<FiTrash2 aria-hidden="true" />}
                aria-label={`Remove allocation ${index + 1}`}
                variant="danger"
                size="sm"
                onClick={() =>
                  setAllocations((current) => current.filter((_item, itemIndex) => itemIndex !== index))
                }
                disabled={allocations.length === 1}
              />
            )}
          </div>
        ))}

        {errors.allocations && (
          <p role="alert" className="text-sm text-danger">{errors.allocations}</p>
        )}
      </div>
    </FormDialog>
  );
}
