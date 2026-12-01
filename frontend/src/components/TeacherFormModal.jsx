import { useEffect, useRef, useState } from "react";
import { FaCamera, FaUserCircle } from "react-icons/fa";
import API from "../services/api";
import FormDialog from "./UI/FormDialog";
import Input from "./UI/Input";
import Select from "./UI/Select";
import { notification } from "./UI/notification";

const emptyProfile = {
  employeeId: "",
  phone: "",
  gender: "",
  dateOfBirth: "",
  designation: "",
  department: "",
  qualification: "",
  specialization: "",
  joiningDate: "",
  employmentType: "full_time",
  address: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
};

const formatDate = (value) => value ? new Date(value).toISOString().slice(0, 10) : "";

const formForTeacher = (teacher) => {
  const { photo: _photo, ...profile } = teacher?.teacherProfile || {};
  return {
    name: teacher?.name || "",
    email: teacher?.email || "",
    teacherProfile: {
      ...emptyProfile,
      ...profile,
      dateOfBirth: formatDate(teacher?.teacherProfile?.dateOfBirth),
      joiningDate: formatDate(teacher?.teacherProfile?.joiningDate),
    },
  };
};

export default function TeacherFormModal({ isOpen, onClose, onSubmit, teacher }) {
  const [form, setForm] = useState(() => formForTeacher(teacher));
  const [saving, setSaving] = useState(false);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const photoUrl = useRef(null);
  const photoFileRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !teacher?.teacherProfile?.photo) return undefined;
    let active = true;
    let createdUrl;
    API.get(`/teachers/${teacher._id}/photo`, { responseType: "blob" })
      .then((response) => {
        if (!active || photoFileRef.current) return;
        createdUrl = URL.createObjectURL(response.data);
        photoUrl.current = createdUrl;
        setPhotoPreview(createdUrl);
      })
      .catch((error) => {
        if (active && error.response?.status !== 404) {
          notification.error(error.response?.data?.message || "Unable to load teacher photo");
        }
      });
    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
        if (photoUrl.current === createdUrl) photoUrl.current = null;
      }
    };
  }, [teacher, isOpen]);

  useEffect(
    () => () => {
      if (photoUrl.current) URL.revokeObjectURL(photoUrl.current);
    },
    [],
  );

  const updateProfile = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({
      ...current,
      teacherProfile: { ...current.teacherProfile, [name]: value },
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      return await onSubmit({
        name: form.name.trim(),
        email: form.email.trim(),
        teacherProfile: {
          ...form.teacherProfile,
          employeeId: form.teacherProfile.employeeId.trim().toUpperCase(),
        },
      }, photoFile);
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      notification.error("Choose a JPG, PNG, or WebP image up to 2 MB");
      return;
    }
    if (photoUrl.current) URL.revokeObjectURL(photoUrl.current);
    const preview = URL.createObjectURL(file);
    photoUrl.current = preview;
    photoFileRef.current = file;
    setPhotoFile(file);
    setPhotoPreview(preview);
  };

  return (
    <FormDialog
      visible={isOpen}
      onHide={onClose}
      title={teacher ? "Edit teacher profile" : "Add teacher"}
      subtitle="Manage contact details and professional information."
      size="lg"
      onSubmit={handleSubmit}
      saving={saving}
      submitLabel={teacher ? "Save changes" : "Create teacher"}
    >
        <section className="space-y-4 md:col-span-2">
          <div className="grid gap-4 sm:grid-cols-[104px_minmax(0,1fr)]">
            <label className="premium-file-dropzone flex cursor-pointer flex-col items-center gap-2 text-center">
              <span className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl border border-[var(--color-form-border)] bg-[var(--color-app-bg)] text-4xl text-[var(--color-muted)]">
                {photoPreview ? <img src={photoPreview} alt="Teacher profile preview" className="h-full w-full object-cover" /> : <FaUserCircle />}
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--color-primary)]"><FaCamera /> {photoPreview ? "Change photo" : "Upload photo"}</span>
              <span className="text-xs font-normal text-[var(--color-muted)]">JPG, PNG, WebP · Max 2 MB</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={handlePhotoChange} />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Full name *" required maxLength={50} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
              <Input label="Work email *" required type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} />
              <Input label="Employee ID *" required maxLength={30} value={form.teacherProfile.employeeId} onChange={updateProfile} name="employeeId" />
              <Select label="Gender *" required value={form.teacherProfile.gender} onChange={updateProfile} name="gender">
                <option value="">Select gender</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
              </Select>
            </div>
          </div>
        </section>

        <section className="border-t border-[var(--color-border)] pt-6 md:col-span-2">
          <h3 className="mb-4 text-[var(--font-size-section-title)] font-semibold text-[var(--color-text)]">Professional information</h3>
          <div className="grid gap-4 md:grid-cols-2 md:gap-6">
            {[
              ["designation", "Designation", "text"],
              ["department", "Department", "text"],
              ["qualification", "Highest qualification", "text"],
              ["specialization", "Subject specialization", "text"],
              ["phone", "Phone number", "tel"],
              ["dateOfBirth", "Date of birth", "date"],
              ["joiningDate", "Joining date", "date"],
              ["emergencyContactName", "Emergency contact name", "text"],
              ["emergencyContactPhone", "Emergency contact phone", "tel"],
            ].map(([name, label, type]) => (
              <Input key={name} label={`${label} *`} required type={type} name={name} value={form.teacherProfile[name]} onChange={updateProfile} maxLength={name === "address" ? 500 : undefined} />
            ))}
            <Select label="Employment type *" required name="employmentType" value={form.teacherProfile.employmentType} onChange={updateProfile}>
              <option value="full_time">Full-time</option><option value="part_time">Part-time</option><option value="contract">Contract</option>
            </Select>
            <label className="premium-field block md:col-span-2">
              <span className="premium-field-label mb-1.5 block">Address <span className="premium-required-marker">*</span></span>
              <textarea
                name="address"
                value={form.teacherProfile.address}
                onChange={updateProfile}
                maxLength={500}
                rows={3}
                required
                className="premium-form-control mt-1.5 w-full resize-y rounded-[var(--radius-control)] border px-3.5 py-2.5 text-sm"
              />
            </label>
          </div>
        </section>
    </FormDialog>
  );
}
