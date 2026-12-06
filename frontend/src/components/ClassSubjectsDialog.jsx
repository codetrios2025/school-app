import { useEffect, useState } from "react";
import { FiBookOpen, FiTrash2 } from "react-icons/fi";
import API from "../services/api";
import FormDialog from "./UI/FormDialog";
import Select from "./UI/Select";
import Input from "./UI/Input";
import SecondaryButton from "./UI/SecondaryButton";
import StatusBadge from "./UI/StatusBadge";
import IconButton from "./UI/IconButton";
import ConfirmPopup from "./UI/ConfirmPopup";
import { notify } from "../utils/toast.jsx";

export default function ClassSubjectsDialog({ schoolClass, onClose }) {
  const [mappings, setMappings] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [teachersLoading, setTeachersLoading] = useState(false);
  const [form, setForm] = useState({ subjectId: "", teacherId: "", periodsPerWeek: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [removeTarget, setRemoveTarget] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([
      API.get(`/classes/${schoolClass._id}/subjects`),
      API.get("/subjects", { params: { page: 1, limit: 100 } }),
    ])
      .then(([mappingResponse, subjectResponse]) => {
        if (!active) return;
        setMappings(mappingResponse.data.data || []);
        setSubjects(subjectResponse.data.data || []);
        setError("");
      })
      .catch((requestError) => {
        if (!active) return;
        const message = requestError.response?.data?.message || "Unable to load class subjects";
        setError(message);
        notify.error(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [schoolClass._id, reload]);

  const retry = () => {
    setLoading(true);
    setError("");
    setReload((current) => current + 1);
  };

  useEffect(() => {
    let active = true;
    if (!form.subjectId) return undefined;
    API.get("/teachers", {
      params: { page: 1, limit: 100, status: "active" },
    })
      .then((response) => {
        if (active) setTeachers(response.data.data || []);
      })
      .catch((requestError) => {
        if (active) {
          setTeachers([]);
          notify.error(requestError.response?.data?.message || "Unable to load eligible teachers");
        }
      })
      .finally(() => {
        if (active) setTeachersLoading(false);
      });
    return () => { active = false; };
  }, [form.subjectId]);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await API.post(`/classes/${schoolClass._id}/subjects`, {
        subjectId: form.subjectId,
        teacherId: form.teacherId,
        ...(form.periodsPerWeek && { periodsPerWeek: Number(form.periodsPerWeek) }),
      });
      setMappings((current) => [...current, response.data.data]);
      setForm({ subjectId: "", teacherId: "", periodsPerWeek: "" });
      notify.success("Subject assigned to class");
      return true;
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to assign subject");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!removeTarget) return;
    try {
      await API.delete(`/classes/${schoolClass._id}/subjects/${removeTarget._id}`);
      setMappings((current) => current.filter((mapping) => mapping._id !== removeTarget._id));
      notify.success("Class subject assignment removed");
    } catch (requestError) {
      notify.error(requestError.response?.data?.message || "Unable to remove class subject");
    } finally {
      setRemoveTarget(null);
    }
  };

  return (
    <>
      <FormDialog
        visible
        onHide={onClose}
        title={`Subjects · ${schoolClass.className} ${schoolClass.section}`}
        subtitle="Assign subjects and eligible teachers for the selected academic year."
        size="lg"
        onSubmit={save}
        saving={saving}
        submitLabel="Assign subject"
      >
        {error && (
          <div className="md:col-span-2 rounded-card border border-danger/30 bg-danger/5 p-3 text-sm text-danger" role="alert">
            {error}
            <SecondaryButton className="ml-3" onClick={retry}>Retry</SecondaryButton>
          </div>
        )}
        {loading ? (
          <div className="md:col-span-2 animate-pulse rounded-control bg-[var(--color-app-bg)] p-6 text-sm text-muted" role="status">
            Loading class subjects…
          </div>
        ) : (
          <>
            <section className="space-y-3 md:col-span-2">
              <h3 className="font-semibold text-[var(--color-text)]">Current assignments</h3>
              {mappings.length ? (
                <div className="divide-y divide-[var(--color-border)] rounded-control border border-[var(--color-border)]">
                  {mappings.map((mapping) => (
                    <div key={mapping._id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                      <div>
                        <p className="font-medium text-[var(--color-text)]">{mapping.subjectId?.name || "Subject"}</p>
                        <p className="mt-1 text-sm text-muted">
                          {mapping.teacherId?.name || "Teacher"} · {mapping.periodsPerWeek ? `${mapping.periodsPerWeek} periods/week` : "Periods not specified"}
                        </p>
                      </div>
                      <IconButton
                        icon={<FiTrash2 aria-hidden="true" />}
                        aria-label={`Remove ${mapping.subjectId?.name || "subject"} assignment`}
                        variant="danger"
                        size="sm"
                        onClick={() => setRemoveTarget(mapping)}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-control border border-dashed border-[var(--color-border)] p-4 text-sm text-muted">
                  No subjects are assigned to this class for the selected year.
                </p>
              )}
            </section>
            <div className="md:col-span-2">
              <h3 className="mb-3 inline-flex items-center gap-2 font-semibold text-[var(--color-text)]">
                <FiBookOpen aria-hidden="true" /> Add a class subject
              </h3>
              {!subjects.length && <p className="mb-3 text-sm text-muted">Create subjects before assigning them to a class.</p>}
            </div>
            <Select
              label="Subject *"
              required
              value={form.subjectId}
              onChange={(event) => {
                const subjectId = event.target.value;
                setForm((current) => ({ ...current, subjectId, teacherId: "" }));
                setTeachersLoading(Boolean(subjectId));
              }}
            >
              <option value="">Select subject</option>
              {subjects
                .filter((subject) => !mappings.some((mapping) =>
                  String(mapping.subjectId?._id || mapping.subjectId) === String(subject._id)))
                .map((subject) => <option key={subject._id} value={subject._id}>{subject.name}</option>)}
            </Select>
            <Select
              label="Teacher *"
              required
              disabled={!form.subjectId || teachersLoading || !teachers.length}
              value={form.teacherId}
              onChange={(event) => setForm((current) => ({ ...current, teacherId: event.target.value }))}
              hint={teachersLoading
                ? "Loading eligible teachers…"
                : form.subjectId && !teachers.length
                  ? "No active teacher is available."
                  : undefined}
            >
              <option value="">Select eligible teacher</option>
              {teachers.map((teacher) => <option key={teacher._id} value={teacher._id}>{teacher.name}</option>)}
            </Select>
            <Input
              label="Periods per week"
              type="number"
              min="1"
              max="60"
              value={form.periodsPerWeek}
              onChange={(event) => setForm((current) => ({ ...current, periodsPerWeek: event.target.value }))}
              hint="Optional"
            />
            <div className="flex items-end text-sm text-muted">
              Class subjects define what teachers teach in each class for the selected year.
            </div>
            {!mappings.length && (
              <div className="md:col-span-2">
                <StatusBadge tone="warning">Timetable scheduling requires a class subject assignment</StatusBadge>
              </div>
            )}
          </>
        )}
      </FormDialog>
      <ConfirmPopup
        visible={Boolean(removeTarget)}
        onHide={() => setRemoveTarget(null)}
        header="Remove subject assignment?"
        message={`Remove ${removeTarget?.subjectId?.name || "this subject"} from ${schoolClass.className} ${schoolClass.section}?`}
        acceptLabel="Remove"
        accept={remove}
      />
    </>
  );
}
