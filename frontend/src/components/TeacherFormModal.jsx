import { useEffect, useRef, useState } from "react";
import { FaCamera, FaUserCircle } from "react-icons/fa";
import { Link } from "react-router-dom";
import API from "../services/api";
import FormDialog from "./UI/FormDialog";
import Input from "./UI/Input";
import { EmailInput, NameInput, PhoneInput } from "./UI/ValidatedInputs";
import Select from "./UI/Select";
import { notify } from "../utils/toast.jsx";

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
  leavingDate: "",
  employmentType: "full_time",
  address: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  subjectIds: [],
};

const formatDate = (value) => value ? new Date(value).toISOString().slice(0, 10) : "";

const formForTeacher = (teacher) => {
  const { photo: _photo, ...profile } = teacher?.teacherProfile || {};
  return {
    name: teacher?.name || "",
    email: teacher?.email || "",
    createLogin: true,
    teacherProfile: {
      ...emptyProfile,
      ...profile,
      dateOfBirth: formatDate(teacher?.teacherProfile?.dateOfBirth),
      joiningDate: formatDate(teacher?.teacherProfile?.joiningDate),
      leavingDate: formatDate(teacher?.teacherProfile?.leavingDate),
    },
  };
};

export default function TeacherFormModal({ isOpen, onClose, onSubmit, teacher, employmentConflict }) {
  const [form, setForm] = useState(() => formForTeacher(teacher));
  const [saving, setSaving] = useState(false);
  const [subjects, setSubjects] = useState([]);
  const [subjectsLoading, setSubjectsLoading] = useState(true);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const photoUrl = useRef(null);
  const photoFileRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    API.get("/subjects", { params: { page: 1, limit: 100 } })
      .then((response) => {
        if (active) setSubjects(response.data.data || []);
      })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Unable to load subjects");
      })
      .finally(() => {
        if (active) setSubjectsLoading(false);
      });
    return () => { active = false; };
  }, [isOpen]);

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
          notify.error(error.response?.data?.message || "Unable to load teacher photo");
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
        createLogin: form.createLogin,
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
      notify.error("Choose a JPG, PNG, or WebP image up to 2 MB");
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
        {employmentConflict && (
          <div role="alert" className="rounded-card border border-warning/30 bg-warning/10 p-3 text-sm text-[var(--color-text)] md:col-span-2">
            {employmentConflict.message}{" "}
            <Link className="font-semibold underline" to={employmentConflict.action.path}>Review conflicting records</Link>
          </div>
        )}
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
              <NameInput label="Full name *" required maxLength={60} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
              <EmailInput label="Work email *" required value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} />
              <Input label="Employee ID *" required maxLength={30} value={form.teacherProfile.employeeId} onChange={updateProfile} name="employeeId" />
              <Select label="Gender *" required value={form.teacherProfile.gender} onChange={updateProfile} name="gender">
                <option value="">Select gender</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
              </Select>
            </div>
          </div>
          {!teacher && (
            <label className="flex items-start gap-3 rounded-lg border border-[var(--color-border)] p-3 text-sm text-[var(--color-text)]">
              <input
                type="checkbox"
                checked={form.createLogin}
                onChange={(event) => setForm((current) => ({ ...current, createLogin: event.target.checked }))}
                className="mt-1 accent-[var(--color-primary)]"
              />
              <span>
                <span className="block font-medium">Create teacher login</span>
                <span className="mt-0.5 block text-xs text-muted">When enabled, the teacher receives temporary login credentials.</span>
              </span>
            </label>
          )}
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
              ["leavingDate", "Leaving date", "date"],
              ["emergencyContactName", "Emergency contact name", "text"],
              ["emergencyContactPhone", "Emergency contact phone", "tel"],
            ].map(([name, label, type]) => {
              const FieldInput = name === "emergencyContactName"
                ? NameInput
                : ["phone", "emergencyContactPhone"].includes(name) ? PhoneInput : Input;
              const isOptional = name === "leavingDate";
              return <FieldInput key={name} label={`${label}${isOptional ? "" : " *"}`} required={!isOptional} min={isOptional ? form.teacherProfile.joiningDate : undefined} type={type} name={name} value={form.teacherProfile[name]} onChange={updateProfile} maxLength={name === "address" ? 500 : undefined} />;
            })}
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
          <fieldset className="mt-5">
            <legend className="mb-2 text-sm font-medium text-[var(--color-text)]">Subjects this teacher can teach</legend>
            <p className="mb-3 text-xs text-muted">Class subject and timetable assignments will only offer these subjects.</p>
            {subjectsLoading ? (
              <p className="text-sm text-muted" role="status">Loading subjects…</p>
            ) : subjects.length ? (
              <div className="grid gap-2 rounded-control border border-[var(--color-border)] p-3 sm:grid-cols-2 lg:grid-cols-3">
                {subjects.map((subject) => {
                  const checked = form.teacherProfile.subjectIds.includes(subject._id);
                  return (
                    <label key={subject._id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-[var(--color-text)] hover:bg-[var(--color-app-bg)]">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) => setForm((current) => ({
                          ...current,
                          teacherProfile: {
                            ...current.teacherProfile,
                            subjectIds: event.target.checked
                              ? [...current.teacherProfile.subjectIds, subject._id]
                              : current.teacherProfile.subjectIds.filter((id) => id !== subject._id),
                          },
                        }))}
                        className="accent-[var(--color-primary)]"
                      />
                      {subject.name}
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-control border border-dashed border-[var(--color-border)] p-3 text-sm text-muted">
                Add subjects before assigning them to teachers.
              </p>
            )}
          </fieldset>
        </section>
    </FormDialog>
  );
}
