import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { saveAs } from "file-saver";
import { FaDownload, FaEdit, FaUserCircle } from "react-icons/fa";
import { FiCreditCard } from "react-icons/fi";
import API from "../../services/api";
import { notify } from "../../utils/toast.jsx";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import Badge from "../../components/ui/Badge";
import EmptyState from "../../components/ui/EmptyState";
import { Skeleton } from "../../components/ui/Skeleton";
import PageHeader from "../../components/UI/PageHeader";
import Tabs from "../../components/UI/Tabs";
import RecordAuditHistory from "../../components/RecordAuditHistory";
import Can from "../../components/Can";

const formatValue = (value) => value || "—";
const formatDate = (value) => value ? new Date(value).toLocaleDateString() : "—";

function Detail({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-2 break-words text-sm font-medium text-[var(--color-text)]">{formatValue(value)}</dd>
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

export default function StudentDetails() {
  const { id } = useParams();
  const [student, setStudent] = useState(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailTab, setDetailTab] = useState("details");

  useEffect(() => {
    let active = true;
    let createdPhotoUrl;
    const loadStudent = async () => {
      try {
        const response = await API.get(`/students/${id}`);
        const record = response.data.data;
        if (!active) return;
        setStudent(record);
        if (record.photo) {
          try {
            const photoResponse = await API.get(`/students/${id}/files/photo`, { responseType: "blob" });
            if (!active) return;
            createdPhotoUrl = URL.createObjectURL(photoResponse.data);
            setPhotoUrl(createdPhotoUrl);
          } catch (photoError) {
            if (active && photoError.response?.status !== 404) {
              notify.error(photoError.response?.data?.message || "Unable to load student photo");
            }
          }
        }
      } catch (error) {
        if (active) notify.error(error.response?.data?.message || "Unable to load student details");
      } finally {
        if (active) setLoading(false);
      }
    };
    loadStudent();
    return () => {
      active = false;
      if (createdPhotoUrl) URL.revokeObjectURL(createdPhotoUrl);
    };
  }, [id]);

  const downloadDocument = async (document) => {
    try {
      const response = await API.get(`/students/${id}/files/${document._id}`, { responseType: "blob" });
      saveAs(response.data, document.originalName);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to download student document");
    }
  };

  if (loading) {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title="Student details" subtitle="Loading student profile..." breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, { label: "Students", to: "/students" }, "Student details"]} />
        <Skeleton className="h-16 w-full" /><Skeleton className="h-28 w-full" /><Skeleton className="h-52 w-full" />
      </section>
    );
  }

  if (!student) {
    return (
      <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
        <PageHeader title="Student details" subtitle="Student profile information is unavailable." breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, { label: "Students", to: "/students" }, "Student details"]} />
        <Card><EmptyState title="Student details unavailable" action={<Link to="/students"><Button>Return to students</Button></Link>} /></Card>
      </section>
    );
  }

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Student details"
        subtitle="Personal, enrollment, and contact information."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, { label: "Students", to: "/students" }, student.userId?.name || "Profile"]}
        actions={<div className="flex flex-wrap gap-2"><Can module="id_cards" action="create"><Link to={`/id-cards?memberType=student&member=${student._id}`}><Button variant="outline"><FiCreditCard /> Issue ID card</Button></Link></Can><Can module="students" action="edit"><Link to={`/students/${student._id}/edit`}><Button><FaEdit /> Edit student</Button></Link></Can></div>}
      />

      <Tabs
        value={detailTab}
        onChange={setDetailTab}
        tabs={[
          { value: "details", label: "Details" },
          { value: "history", label: "History" },
        ]}
      />
      {detailTab === "history" ? (
        <RecordAuditHistory entityType="Student" entityId={student._id} />
      ) : (
      <>
      <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-6">
        <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[var(--color-app-bg)] text-5xl text-muted">
          {photoUrl ? <img src={photoUrl} alt={`${student.userId?.name || "Student"} profile`} className="h-full w-full object-cover" /> : <FaUserCircle />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-section-title font-semibold text-[var(--color-text)]">{student.userId?.name || "Student"}</h2>
          <p className="mt-2 text-sm text-muted">{student.userId?.email || "No email"}{student.admissionNo ? ` · Admission ${student.admissionNo}` : ""}</p>
          <p className="mt-2 text-sm text-muted">{student.classId ? `Class ${student.classId.className} · Section ${student.classId.section}` : "Class not assigned"}</p>
        </div>
        <Badge variant={student.status === "inactive" ? "neutral" : "success"}>{student.status || "active"}</Badge>
      </Card>

      <Section title="Personal information">
        <Detail label="Admission number" value={student.admissionNo} /><Detail label="Roll number" value={student.rollNumber} /><Detail label="Gender" value={student.gender} />
        <Detail label="Date of birth" value={formatDate(student.dateOfBirth)} /><Detail label="Blood group" value={student.bloodGroup} /><Detail label="Category" value={student.category} />
        <Detail label="Religion" value={student.religion} /><Detail label="Nationality" value={student.nationality} /><Detail label="Aadhaar number" value={student.aadhaarNumber} />
        <Detail label="APAAR ID" value={student.apaarId} /><Detail label="PEN" value={student.pen} /><Detail label="SRN number" value={student.srnNumber} /><Detail label="Family ID" value={student.familyId} />
      </Section>

      <Section title="Parent and guardian information">
        <Detail label="Father name" value={student.fatherName} /><Detail label="Father contact" value={student.fatherContactNumber} /><Detail label="Mother name" value={student.motherName} />
        <Detail label="Mother contact" value={student.motherContactNumber} /><Detail label="Parent email" value={student.parentEmail} /><Detail label="Primary contact" value={student.contactNumber} />
        <Detail label="Guardian name" value={student.guardianName} /><Detail label="Guardian relation" value={student.guardianRelation} /><Detail label="Guardian contact" value={student.guardianContactNumber} />
      </Section>

      <Section title="Address and emergency contact">
        <Detail label="Address line 1" value={student.address?.line1} /><Detail label="Address line 2" value={student.address?.line2} /><Detail label="City" value={student.address?.city} />
        <Detail label="District" value={student.address?.district} /><Detail label="State" value={student.address?.state} /><Detail label="Country" value={student.address?.country} />
        <Detail label="Pincode" value={student.address?.pincode} /><Detail label="Emergency contact" value={student.emergencyContactName} /><Detail label="Emergency phone" value={student.emergencyContactNumber} />
        <Detail label="Emergency relation" value={student.emergencyContactRelation} />
      </Section>

      <Card className="p-4 sm:p-6">
        <h2 className="border-b border-[var(--color-border)] pb-3 text-section-title font-semibold text-[var(--color-text)]">Documents</h2>
        {!student.documents?.length ? (
          <p className="pt-4 text-sm text-muted">No documents uploaded.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--color-border)]">
            {student.documents.map((document) => (
              <li key={document._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="text-sm font-medium text-[var(--color-text)]">{document.originalName}</span>
                <Button variant="outline" size="sm" onClick={() => downloadDocument(document)}><FaDownload /> Download</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      </>
      )}
    </section>
  );
}
