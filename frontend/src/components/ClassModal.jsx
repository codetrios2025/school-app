import { useState } from "react";
import FormDialog from "./UI/FormDialog";
import Input from "./UI/Input";
import { EntityNameInput } from "./UI/ValidatedInputs";
import Select from "./UI/Select";

const emptyForm = { className: "", section: "", classTeacherId: "" };

export default function ClassModal({ isOpen, onClose, onSubmit, editData, teachers = [] }) {
  const [form, setForm] = useState(() => editData ? {
    className: editData.className || "",
    section: editData.section || "",
    classTeacherId: editData.classTeacherId?._id || "",
  } : emptyForm);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    const nextErrors = {};
    if (!form.className.trim()) nextErrors.className = "Class is required.";
    if (!form.section.trim()) nextErrors.section = "Section is required.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return false;

    setSaving(true);
    try {
      const saved = await onSubmit(form);
      if (saved === true) {
        setForm(emptyForm);
        setErrors({});
      }
      return saved === true;
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      visible={isOpen}
      onHide={onClose}
      title={editData ? "Edit class" : "Add class"}
      subtitle="Set the class and section details."
      size="sm"
      onSubmit={handleSubmit}
      saving={saving}
      submitLabel={editData ? "Save changes" : "Add class"}
    >
      <EntityNameInput
        label="Class name"
        required
        name="className"
        placeholder="e.g. Grade 10"
        value={form.className}
        error={errors.className}
        onChange={(event) => {
          setForm((current) => ({ ...current, className: event.target.value }));
          if (errors.className) setErrors((current) => ({ ...current, className: "" }));
        }}
      />
      <Input
        label="Section"
        required
        name="section"
        placeholder="e.g. A"
        value={form.section}
        error={errors.section}
        onChange={(event) => {
          setForm((current) => ({ ...current, section: event.target.value }));
          if (errors.section) setErrors((current) => ({ ...current, section: "" }));
        }}
      />
      <div className="md:col-span-2">
        <Select
          label="Class teacher"
          name="classTeacherId"
          value={form.classTeacherId}
          onChange={(event) => setForm((current) => ({ ...current, classTeacherId: event.target.value }))}
        >
          <option value="">Not assigned</option>
          {teachers.map((teacher) => (
            <option key={teacher._id} value={teacher._id}>
              {teacher.name}{teacher.teacherProfile?.employeeId ? ` · ${teacher.teacherProfile.employeeId}` : ""}
            </option>
          ))}
        </Select>
      </div>
    </FormDialog>
  );
}
