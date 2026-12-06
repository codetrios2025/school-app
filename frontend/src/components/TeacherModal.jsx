import { useState } from "react";
import FormDialog from "./UI/FormDialog";
import Input from "./UI/Input";
import { EmailInput, NameInput } from "./UI/ValidatedInputs";

const emptyForm = { name: "", email: "", password: "" };

export default function TeacherModal({ isOpen, onClose, onSubmit, editData }) {
  const [form, setForm] = useState(() => editData
    ? { name: editData.name || "", email: editData.email || "", password: "" }
    : emptyForm);
  const [saving, setSaving] = useState(false);

  const update = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
  };

  const handleSubmit = async () => {
    setSaving(true);
    try {
      const saved = await onSubmit(form);
      if (saved === true) setForm(emptyForm);
      return saved === true;
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      visible={isOpen}
      onHide={onClose}
      title={editData ? "Edit teacher" : "Add teacher"}
      subtitle="Manage teacher account details."
      size="sm"
      onSubmit={handleSubmit}
      saving={saving}
      submitLabel={editData ? "Save changes" : "Add teacher"}
    >
      <NameInput label="Name" required value={form.name} onChange={update("name")} />
      <EmailInput label="Email" required value={form.email} onChange={update("email")} />
      {!editData && <Input label="Password" type="password" value={form.password} onChange={update("password")} />}
    </FormDialog>
  );
}
