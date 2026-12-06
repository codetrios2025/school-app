import { useState } from "react";
import FormDialog from "./UI/FormDialog";
import Input from "./UI/Input";
import { EmailInput, NameInput, PhoneInput } from "./UI/ValidatedInputs";
import Select from "./UI/Select";
import { notify } from "../utils/toast.jsx";

const emptyForm = {
  name: "",
  email: "",
  rollNumber: "",
  classId: "",
  parentName: "",
  parentEmail: "",
  contactNumber: "",
};

const formForStudent = (student) => student ? {
  name: student.userId?.name || "",
  email: student.userId?.email || "",
  rollNumber: student.rollNumber || "",
  classId: typeof student.classId === "object" ? student.classId?._id || "" : student.classId || "",
  parentName: student.parentName || "",
  parentEmail: student.parentEmail || "",
  contactNumber: student.contactNumber || "",
} : emptyForm;

export default function StudentModal({ isOpen, onClose, onSubmit, editData, classes = [] }) {
  const [form, setForm] = useState(() => formForStudent(editData));
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      notify.error("Student name is required");
      return false;
    }
    if (!form.rollNumber.trim()) {
      notify.error("Roll number is required");
      return false;
    }
    if (form.parentEmail && !/\S+@\S+\.\S+/.test(form.parentEmail)) {
      notify.error("Enter a valid parent email");
      return false;
    }

    setSaving(true);
    try {
      const saved = await onSubmit(form);
      if (saved === true) setForm(emptyForm);
      return saved === true;
    } finally {
      setSaving(false);
    }
  };

  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
  };

  return (
    <FormDialog
      visible={isOpen}
      onHide={onClose}
      title={editData ? "Edit student" : "Add student"}
      subtitle="Manage enrollment and guardian contact details."
      size="md"
      onSubmit={handleSubmit}
      saving={saving}
      submitLabel={editData ? "Save changes" : "Add student"}
    >
      <NameInput label="Student name" required value={form.name} onChange={update("name")} />
      <EmailInput label="Student email" required value={form.email} onChange={update("email")} />
      <Input label="Roll number" required value={form.rollNumber} onChange={update("rollNumber")} />
      <Select label="Class" required value={form.classId} onChange={update("classId")}>
        <option value="">Select class</option>
        {classes.map((schoolClass) => (
          <option key={schoolClass._id} value={schoolClass._id}>
            {schoolClass.className} - {schoolClass.section}
          </option>
        ))}
      </Select>
      <NameInput label="Parent name" value={form.parentName} onChange={update("parentName")} />
      <EmailInput label="Parent email" value={form.parentEmail} onChange={update("parentEmail")} />
      <PhoneInput label="Contact number" value={form.contactNumber} onChange={update("contactNumber")} />
    </FormDialog>
  );
}
