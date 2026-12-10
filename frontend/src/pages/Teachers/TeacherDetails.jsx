import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FaEdit, FaUserCircle } from "react-icons/fa";
import { FiCreditCard } from "react-icons/fi";
import API from "../../services/api";
import TeacherFormModal from "../../components/TeacherFormModal";
import Card from "../../components/UI/Card";
import Button from "../../components/UI/Button";
import Badge from "../../components/UI/Badge";
import EmptyState from "../../components/UI/EmptyState";
import { Skeleton } from "../../components/UI/Skeleton";
import PageHeader from "../../components/UI/PageHeader";
import { notify } from "../../utils/toast.jsx";
import Can from "../../components/Can";

const showValue = (value) => value || "—";
const formatDate = (value) => value ? new Date(value).toLocaleDateString() : "—";

function Detail({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-2 break-words text-sm font-medium text-[var(--color-text)]">{showValue(value)}</dd>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <Card className="p-4 sm:p-6">
      <h2 className="border-b border-[var(--color-border)] pb-3 text-section-title font-semibold text-[var(--color-text)]">{title}</h2>
      <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 sm:gap-y-6 lg:grid-cols-3">{children}</dl>
    </Card>
  );
}

export default function TeacherDetails() {
  const { id } = useParams();
  const [teacher, setTeacher] = useState(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [employmentConflict, setEmploymentConflict] = useState(null);

  useEffect(() => {
    let active = true;
    let createdPhotoUrl;
    const loadTeacher = async () => {
      try {
        const response = await API.get(`/teachers/${id}`);
        const record = response.data.data;
        if (!active) return;
        setTeacher(record);
        if (record.teacherProfile?.photo?.mimeType) {
          const photoResponse = await API.get(`/teachers/${id}/photo`, { responseType: "blob" });
          if (!active) return;
          createdPhotoUrl = URL.createObjectURL(photoResponse.data);
          setPhotoUrl(createdPhotoUrl);
        }
      } catch (error) {
        if (active && error.response?.status !== 404) {
          notify.error(error.response?.data?.message || "Unable to load teacher details");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadTeacher();
    return () => {
      active = false;
      if (createdPhotoUrl) URL.revokeObjectURL(createdPhotoUrl);
    };
  }, [id]);

  if (loading) {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title="Teacher details" subtitle="Loading teacher profile..." breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, { label: "Teachers", to: "/teachers" }, "Teacher details"]} />
        <Skeleton className="h-16 w-full" /><Skeleton className="h-28 w-full" /><Skeleton className="h-52 w-full" />
      </section>
    );
  }

  if (!teacher) {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title="Teacher details" subtitle="Teacher profile information is unavailable." breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, { label: "Teachers", to: "/teachers" }, "Teacher details"]} />
        <Card><EmptyState title="Teacher details unavailable" action={<Link to="/teachers"><Button>Return to teachers</Button></Link>} /></Card>
      </section>
    );
  }

  const profile = teacher.teacherProfile || {};
  const saveTeacher = async (form, photoFile) => {
    try {
      const teacherData = new FormData();
      teacherData.append("teacherData", JSON.stringify(form));
      if (photoFile) teacherData.append("photo", photoFile);
      const response = await notify.promise(
        API.put(`/teachers/${teacher._id}`, teacherData),
        {
          loading: "Saving teacher...",
          success: "Teacher profile updated",
          error: (requestError) => requestError.response?.data?.message || "Unable to save teacher",
        },
      );
      setTeacher(response.data.data);
      if (photoFile) {
        const photoResponse = await API.get(`/teachers/${teacher._id}/photo`, { responseType: "blob" });
        setPhotoUrl((currentUrl) => {
          if (currentUrl) URL.revokeObjectURL(currentUrl);
          return URL.createObjectURL(photoResponse.data);
        });
      }
      setEditOpen(false);
      setEmploymentConflict(null);
      return true;
    } catch (error) {
      if (error.response?.data?.code === "EMPLOYMENT_DATE_CONFLICT") {
        setEmploymentConflict(error.response.data);
      }
      notify.error(error.response?.data?.message || "Unable to save teacher");
      return false;
    }
  };

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Teacher details"
        subtitle="Professional, employment, and account information."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, { label: "Teachers", to: "/teachers" }, teacher.name]}
        actions={<div className="flex flex-wrap gap-2"><Can module="id_cards" action="create"><Link to={`/id-cards?memberType=staff&member=${teacher._id}`}><Button variant="outline"><FiCreditCard /> Issue ID card</Button></Link></Can><Can module="teachers" action="edit"><Button onClick={() => setEditOpen(true)}><FaEdit /> Edit teacher</Button></Can></div>}
      />

      <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-6">
        <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[var(--color-app-bg)] text-5xl text-muted">
          {photoUrl ? <img src={photoUrl} alt={`${teacher.name} profile`} className="h-full w-full object-cover" /> : <FaUserCircle />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-section-title font-semibold text-[var(--color-text)]">{teacher.name}</h2>
          <p className="mt-2 text-sm text-muted">{teacher.email}</p>
          <p className="mt-2 text-sm text-muted">{profile.designation || "Teacher"}{profile.department ? ` · ${profile.department}` : ""}</p>
        </div>
        <Badge variant={teacher.status === "inactive" ? "neutral" : "success"}>{teacher.status || "active"}</Badge>
      </Card>

      <Section title="Account details">
        <Detail label="Full name" value={teacher.name} /><Detail label="Work email" value={teacher.email} /><Detail label="Employee ID" value={profile.employeeId} />
        <Detail label="Gender" value={profile.gender} /><Detail label="Phone number" value={profile.phone} /><Detail label="Date of birth" value={formatDate(profile.dateOfBirth)} />
      </Section>

      <Section title="Professional information">
        <Detail label="Designation" value={profile.designation} /><Detail label="Department" value={profile.department} /><Detail label="Highest qualification" value={profile.qualification} />
        <Detail label="Subject specialization" value={profile.specialization} /><Detail label="Joining date" value={formatDate(profile.joiningDate)} /><Detail label="Leaving date" value={formatDate(profile.leavingDate)} /><Detail label="Employment type" value={profile.employmentType?.replace("_", " ")} />
        <Detail label="Address" value={profile.address} />
      </Section>

      <Section title="Emergency contact">
        <Detail label="Contact name" value={profile.emergencyContactName} /><Detail label="Contact phone" value={profile.emergencyContactPhone} />
      </Section>

      {editOpen && <TeacherFormModal key={teacher._id} isOpen={editOpen} onClose={() => setEditOpen(false)} onSubmit={saveTeacher} teacher={teacher} employmentConflict={employmentConflict} />}
    </section>
  );
}
