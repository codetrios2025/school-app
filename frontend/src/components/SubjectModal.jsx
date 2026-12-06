import { useState } from "react";
import FormDialog from "./UI/FormDialog";
import { EntityNameInput } from "./UI/ValidatedInputs";

export default function SubjectModal({
  visible,
  onHide,
  onSubmit,
  editData,
  saving = false,
}) {
  const [name, setName] = useState(editData?.name || "");
  const [nameError, setNameError] = useState("");

  const handleSubmit = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNameError("Subject name is required.");
      return false;
    }

    setNameError("");
    return onSubmit({ name: trimmedName });
  };

  return (
    <FormDialog
      visible={visible}
      onHide={onHide}
      title={editData ? "Edit subject" : "Add subject"}
      subtitle="Maintain the subject directory for your school."
      size="sm"
      onSubmit={handleSubmit}
      saving={saving}
      submitLabel={editData ? "Save changes" : "Add subject"}
    >
      <div className="md:col-span-2">
        <EntityNameInput
          label="Subject name"
          name="subjectName"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (nameError) setNameError("");
          }}
          required
          autoFocus
          error={nameError}
        />
      </div>
    </FormDialog>
  );
}
