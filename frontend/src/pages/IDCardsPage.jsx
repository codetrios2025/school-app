import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FiCreditCard, FiDownload, FiPlus, FiUsers } from "react-icons/fi";
import API from "../services/api";
import {
  Button,
  DetailDrawer,
  FormDialog,
  Input,
  PageHeader,
  PremiumCard,
  PremiumDataTable,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
} from "../components/UI";
import { usePermission } from "../features/auth/permissions";
import { useSelector } from "react-redux";
import { notify } from "../utils/toast.jsx";

const tabs = [
  { value: "cards", label: "Cards" },
  { value: "templates", label: "Templates" },
];
const CARD_FIELDS = [
  ["photo", "Photo"], ["name", "Name"], ["cardNumber", "Card number"],
  ["admissionNo", "Admission number"], ["rollNumber", "Roll number"],
  ["className", "Class"], ["section", "Section"], ["dateOfBirth", "Date of birth"],
  ["bloodGroup", "Blood group"], ["guardianName", "Parent / guardian"],
  ["contactNumber", "Contact"], ["employeeId", "Employee ID"],
  ["designation", "Designation"], ["department", "Department"],
  ["joiningDate", "Joining date"], ["schoolName", "School name"],
  ["branchName", "Branch"], ["academicYear", "Academic year"],
  ["schoolAddress", "School address"], ["schoolPhone", "School phone"],
  ["principalName", "Principal"], ["returnInstructions", "Return instructions"],
  ["signature", "Signature"], ["seal", "Seal"], ["issueDate", "Issue date"],
  ["validUntil", "Valid until"],
];
const initialTemplate = (memberType) => ({
  name: memberType === "student" ? "Student ID Card" : "Staff ID Card",
  memberType,
  frontFields: ["photo", "name", "cardNumber", "className", "rollNumber"],
  backFields: ["schoolName", "schoolAddress", "schoolPhone", "academicYear", "contactNumber", "bloodGroup", "guardianName", "signature", "seal", "returnInstructions", "validUntil"],
  visibleFields: Object.fromEntries(CARD_FIELDS.map(([key]) => [key, true])),
  replacementFeeAmount: 0,
});
const cropPhotoToSquare = async (file) => {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
    throw new Error("Choose a JPG, PNG, or WebP photo no larger than 2 MB.");
  }
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to crop this photo in your browser.");
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 512, 512);
  image.close();
  const blob = await new Promise((resolve, reject) => canvas.toBlob(
    (result) => result ? resolve(result) : reject(new Error("Unable to crop this photo in your browser.")),
    "image/jpeg",
    0.9,
  ));
  return new File([blob], "id-card-photo.jpg", { type: "image/jpeg" });
};

export default function IDCardsPage({ portal = false }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedMemberType = searchParams.get("memberType");
  const requestedMemberId = searchParams.get("member");
  const user = useSelector((state) => state.auth.user);
  const canCreate = usePermission("id_cards", "create");
  const canEdit = usePermission("id_cards", "edit");
  const isOrgAdmin = user?.roleName === "Org Admin";
  const [tab, setTab] = useState("cards");
  const [templates, setTemplates] = useState([]);
  const [records, setRecords] = useState([]);
  const [students, setStudents] = useState([]);
  const [staff, setStaff] = useState([]);
  const [branding, setBranding] = useState({});
  const [brandLogoUrl, setBrandLogoUrl] = useState("");
  const [missingPhotos, setMissingPhotos] = useState([]);
  const [templateDraft, setTemplateDraft] = useState(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [memberType, setMemberType] = useState(["student", "staff"].includes(requestedMemberType) ? requestedMemberType : "student");
  const [classId, setClassId] = useState("");
  const [selection, setSelection] = useState(() => requestedMemberId ? [requestedMemberId] : []);
  const [sideMode, setSideMode] = useState("duplex");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [templateOpen, setTemplateOpen] = useState(false);
  const [reissueOpen, setReissueOpen] = useState(false);
  const [reissueReason, setReissueReason] = useState("");
  const active = records.find((item) => String(item._id) === searchParams.get("record")) || null;

  const loadData = useCallback(async () => {
    try {
      if (portal) {
        const recordResponse = await API.get("/id-cards/records/mine");
        setError("");
        setRecords(recordResponse.data.data || []);
        return;
      }
      const [templateResponse, recordResponse, studentResponse, missingResponse, brandingResponse] = await Promise.all([
        API.get("/id-cards/templates"),
        API.get("/id-cards/records"),
        API.get("/students", { params: { page: 1, limit: 100, status: "active" } }),
        API.get("/id-cards/missing-photos"),
        API.get("/id-cards/branding"),
      ]);
      setError("");
      setTemplates(templateResponse.data.data || []);
      setRecords(recordResponse.data.data || []);
      setStudents(studentResponse.data.data || []);
      setMissingPhotos(missingResponse.data.data || []);
      setBranding(brandingResponse.data.data || {});
      try {
        const staffResponse = await API.get("/id-cards/members/staff");
        setStaff(staffResponse.data.data || []);
      } catch (staffError) {
        setError(staffError.response?.data?.message || "Unable to load teachers and staff.");
      }
    } catch (loadError) {
      setError(loadError.response?.data?.message || "Unable to load ID cards. Please retry.");
    } finally {
      setLoading(false);
    }
  }, [portal]);

  useEffect(() => { Promise.resolve().then(loadData); }, [loadData]);
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    if (!branding.logoUrl) return undefined;
    API.get(branding.logoUrl, { responseType: "blob" })
      .then((response) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(response.data);
        setBrandLogoUrl(objectUrl);
      })
      .catch((logoError) => notify.error(logoError.response?.data?.message || "Unable to load school branding"));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [branding.logoUrl]);
  const classOptions = useMemo(() => [...new Map(students.map((student) => [
    String(student.classId?._id || ""),
    { id: String(student.classId?._id || ""), label: [student.classId?.className, student.classId?.section].filter(Boolean).join(" - ") },
  ]).filter(([id]) => id)).values()], [students]);
  const members = memberType === "student"
    ? students.filter((student) => !classId || String(student.classId?._id) === classId).map((student) => ({
      id: String(student._id),
      name: student.userId?.name || "Student",
      details: [student.classId?.className, student.classId?.section, student.admissionNo].filter(Boolean).join(" · "),
    }))
    : staff.map((person) => ({
      id: String(person._id),
      name: person.name,
      details: person.teacherProfile?.designation || person.teacherProfile?.employeeId || "",
    }));
  const activeCardTemplate = templates.find((item) => item._id === selectedTemplateId && item.memberType === memberType) ||
    templates.find((item) => item.memberType === memberType && item.isDefault) ||
    templates.find((item) => item.memberType === memberType);
  const selectedTemplateDraft = templateDraft || templates[0] || null;
  const previewValues = {
    name: memberType === "student" ? "Student name" : "Staff name",
    cardNumber: "ID-2026-0001",
    admissionNo: "ADM-001",
    rollNumber: "12",
    className: "Class 5",
    section: "A",
    schoolName: branding.schoolName || "School name",
    branchName: branding.branchName || "",
    academicYear: branding.academicYear || "",
    schoolAddress: branding.address || "",
    schoolPhone: branding.phone || "",
    principalName: branding.principalName || "",
    returnInstructions: "Please return to the school office.",
    issueDate: "Issue date",
    validUntil: "Valid until",
  };

  const openRecord = (record) => {
    const next = new URLSearchParams(searchParams);
    next.set("record", String(record._id));
    setSearchParams(next);
  };
  const closeRecord = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("record");
    setSearchParams(next);
  };

  const generate = async () => {
    const template = activeCardTemplate;
    if (!template || !selection.length) {
      notify.error("Select an ID card template and at least one member.");
      return;
    }
    setSaving(true);
    try {
      const response = await API.post("/id-cards/records/generate", {
        memberType,
        memberIds: selection,
        templateId: template._id,
        format: "pdf",
        sideMode,
      }, { responseType: "blob" });
      const missingCount = Number(response.headers["x-id-cards-missing-photos"] || 0);
      const skippedCount = Number(response.headers["x-id-cards-skipped"] || 0);
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "id-cards-a4.pdf";
      anchor.click();
      URL.revokeObjectURL(url);
      notify.success(`Generated ${response.headers["x-id-cards-generated"] || selection.length} ID cards${missingCount ? ` · ${missingCount} missing photos` : ""}${skippedCount ? ` · ${skippedCount} skipped` : ""}`);
      setSelection([]);
      await loadData();
    } catch (generateError) {
      notify.error(generateError.response?.data?.message || "Unable to generate ID cards");
    } finally {
      setSaving(false);
    }
  };

  const downloadCard = async (record) => {
    try {
      const path = portal
        ? `/id-cards/records/mine/${record._id}/pdf`
        : `/id-cards/records/${record._id}/pdf`;
      const response = await API.get(path, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${record.cardNumber}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      notify.error(downloadError.response?.data?.message || "Unable to download ID card");
    }
  };

  const setStatus = async (status) => {
    if (!active) return;
    try {
      await API.patch(`/id-cards/records/${active._id}/status`, { status });
      notify.success(`Card marked ${status}`);
      await loadData();
    } catch (statusError) {
      notify.error(statusError.response?.data?.message || "Unable to update card status");
    }
  };

  const uploadPhoto = async (event) => {
    const file = event.target.files?.[0];
    if (!file || !active) return;
    try {
      const cropped = await cropPhotoToSquare(file);
      const body = new FormData();
      body.append("photo", cropped);
      await API.post(`/id-cards/records/${active._id}/photo`, body);
      notify.success("ID card photo updated");
      await loadData();
    } catch (uploadError) {
      notify.error(uploadError.response?.data?.message || "Unable to upload the photo");
    } finally {
      event.target.value = "";
    }
  };

  const createTemplate = async () => {
    setSaving(true);
    try {
      const { data } = await API.post("/id-cards/templates", initialTemplate(memberType));
      setTemplates((current) => [...current, data.data]);
      setTemplateDraft(data.data);
      setTemplateOpen(false);
      notify.success("ID card template created");
    } catch (saveError) {
      notify.error(saveError.response?.data?.message || "Unable to create the template");
    } finally {
      setSaving(false);
    }
  };

  const saveTemplate = async (event) => {
    event.preventDefault();
    const draft = templateDraft || templates[0];
    if (!draft) return;
    setSaving(true);
    try {
      const { data } = await API.patch(`/id-cards/templates/${draft._id}`, draft);
      setTemplates((current) => current.map((item) => item._id === data.data._id ? data.data : item));
      setTemplateDraft(data.data);
      notify.success("ID card layout saved");
    } catch (saveError) {
      notify.error(saveError.response?.data?.message || "Unable to save the layout");
    } finally {
      setSaving(false);
    }
  };

  const reissue = async () => {
    if (!active) return;
    setSaving(true);
    try {
      await API.post(`/id-cards/records/${active._id}/reissue`, { reason: reissueReason });
      setReissueOpen(false);
      setReissueReason("");
      notify.success("Replacement card issued");
      await loadData();
    } catch (reissueError) {
      notify.error(reissueError.response?.data?.message || "Unable to reissue the card");
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    { field: "fields.name", header: "Name", body: (item) => <button type="button" className="font-semibold text-primary-700 hover:underline" onClick={() => openRecord(item)}>{item.fields?.name || "Member"}</button> },
    { field: "memberType", header: "Type", body: (item) => item.memberType === "staff" ? "Staff" : "Student" },
    { field: "cardNumber", header: "Card number" },
    { field: "issuedAt", header: "Issued", body: (item) => new Date(item.issuedAt).toLocaleDateString() },
    { field: "status", header: "Status", body: (item) => <StatusBadge>{item.status}</StatusBadge> },
    { field: "download", header: "PDF", body: (item) => <Button size="sm" variant="outline" onClick={() => downloadCard(item)}><FiDownload aria-hidden="true" /> PDF</Button> },
  ];

  if (portal) {
    return (
      <div className="space-y-4 sm:space-y-5">
        <PageHeader
          title="My ID cards"
          description="View and download the ID cards issued for your account."
          breadcrumbs={["Portal", "ID Cards"]}
        />
        <PremiumDataTable
          title="Issued ID cards"
          columns={columns}
          data={records}
          loading={loading}
          error={error}
          onRetry={loadData}
          permissionModule="id_cards"
          hideExport
          emptyTitle="No ID cards issued"
          emptyMessage="Your issued student ID cards will appear here."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Certificates & ID Cards"
        description="Issue branch-branded CR80 cards and manage active card records."
        breadcrumbs={["People", "ID Cards"]}
        actions={canCreate ? <Button onClick={generate} loading={saving}><FiCreditCard aria-hidden="true" /> Generate selected</Button> : null}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard label="Active cards" value={records.filter((item) => item.status === "active").length} icon={<FiCreditCard />} loading={loading} />
        <StatCard label="Missing photos" value={missingPhotos.length} icon={<FiUsers />} loading={loading} detail="Members without a saved photo" />
      </div>
      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === "cards" && (
        <div className="space-y-4 sm:space-y-5">
          <PremiumCard className="space-y-4">
            <div className="grid gap-4 md:grid-cols-4">
              <Select label="Member type" value={memberType} onChange={(event) => {
                const nextType = event.target.value;
                setMemberType(nextType);
                setSelection([]);
                setClassId("");
                setSelectedTemplateId("");
              }}>
                <option value="student">Students</option><option value="staff">Teachers and staff</option>
              </Select>
              {memberType === "student" && <Select label="Class and section" value={classId} onChange={(event) => { setClassId(event.target.value); setSelection([]); }}>
                <option value="">All classes</option>
                {classOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </Select>}
              <Select label="Template" value={activeCardTemplate?._id || ""} onChange={(event) => setSelectedTemplateId(event.target.value)}>
                {templates.filter((item) => item.memberType === memberType).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
              </Select>
              <Select label="Print sides" value={sideMode} onChange={(event) => setSideMode(event.target.value)}>
                <option value="duplex">Front and back</option><option value="front">Front only</option><option value="back">Back only</option>
              </Select>
              <div className="flex items-end text-sm text-muted">{selection.length} selected</div>
            </div>
            <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--color-border)]">
              {members.map((member) => (
                <label key={member.id} className="flex cursor-pointer items-center gap-3 border-b border-[var(--color-border)] px-4 py-2.5 last:border-0">
                  <input type="checkbox" checked={selection.includes(member.id)} onChange={(event) => setSelection((current) => event.target.checked ? [...current, member.id] : current.filter((id) => id !== member.id))} />
                  <span className="min-w-0"><span className="block truncate text-sm font-medium text-[var(--color-text)]">{member.name}</span><span className="block truncate text-xs text-muted">{member.details}</span></span>
                </label>
              ))}
              {!members.length && <p className="p-4 text-sm text-muted">No members found for this selection.</p>}
            </div>
          </PremiumCard>

          {missingPhotos.length > 0 && (
            <PremiumCard>
              <h2 className="mb-3 font-semibold text-[var(--color-text)]">Missing photos ({missingPhotos.length})</h2>
              <div className="flex flex-wrap gap-2">{missingPhotos.slice(0, 30).map((item) => <span key={`${item.memberType}:${item.memberId}`} className="rounded-full bg-[var(--color-accent-soft)] px-3 py-1 text-sm text-[var(--color-text)]">{item.name} · initials {item.initials}</span>)}</div>
            </PremiumCard>
          )}

          <PremiumDataTable
            title="Card register"
            columns={columns}
            data={records}
            loading={loading}
            error={error}
            onRetry={loadData}
            permissionModule="id_cards"
            hideExport
            emptyTitle="No ID cards issued"
            emptyMessage="Select members above to generate cards."
            rowActions={{ view: openRecord, canEdit: () => false, canDelete: () => false }}
          />
        </div>
      )}

      {tab === "templates" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <PremiumCard className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-[var(--color-text)]">Card layout</h2>
              {isOrgAdmin && <Button variant="outline" size="sm" onClick={() => setTemplateOpen(true)}><FiPlus aria-hidden="true" /> New template</Button>}
            </div>
            <Select label="Template" value={selectedTemplateDraft?._id || ""} onChange={(event) => setTemplateDraft(templates.find((item) => item._id === event.target.value))}>
              {templates.map((item) => <option key={item._id} value={item._id}>{item.name} · {item.memberType}</option>)}
            </Select>
            {selectedTemplateDraft && (
              <form className="space-y-4" onSubmit={saveTemplate}>
                <Input label="Template name" value={selectedTemplateDraft.name} disabled={!isOrgAdmin} onChange={(event) => setTemplateDraft({ ...selectedTemplateDraft, name: event.target.value })} />
                {selectedTemplateDraft.memberType === "student" && <Input label="Replacement fee (optional)" type="number" min="0" max="10000000" step="0.01" value={selectedTemplateDraft.replacementFeeAmount || 0} disabled={!isOrgAdmin} onChange={(event) => setTemplateDraft({ ...selectedTemplateDraft, replacementFeeAmount: event.target.value })} />}
                <div className="grid gap-4 sm:grid-cols-2">
                  {[["frontFields", "Front"], ["backFields", "Back"]].map(([side, label]) => (
                    <fieldset key={side} className="space-y-2">
                      <legend className="mb-2 text-sm font-semibold text-[var(--color-text)]">{label} fields</legend>
                      {CARD_FIELDS.map(([field, fieldLabel]) => (
                        <label key={field} className="flex items-center gap-2 text-sm text-[var(--color-text)]">
                          <input type="checkbox" disabled={!isOrgAdmin} checked={(selectedTemplateDraft[side] || []).includes(field)} onChange={(event) => setTemplateDraft({
                            ...selectedTemplateDraft,
                            [side]: event.target.checked
                              ? [...(selectedTemplateDraft[side] || []), field]
                              : (selectedTemplateDraft[side] || []).filter((item) => item !== field),
                          })} />
                          {fieldLabel}
                        </label>
                      ))}
                    </fieldset>
                  ))}
                </div>
                {isOrgAdmin && <Button type="submit" loading={saving}>Save layout</Button>}
              </form>
            )}
          </PremiumCard>
          <PremiumCard>
            <h2 className="mb-4 text-lg font-semibold text-[var(--color-text)]">Live preview · CR80</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                ["frontFields", "Front"],
                ["backFields", "Back"],
              ].map(([side, label]) => (
                <div key={side} className="aspect-[85.6/53.98] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] shadow-card">
                  <div className="flex items-center justify-center gap-2 px-2 py-2 text-xs font-semibold text-white" style={{ backgroundColor: branding.primaryColor || "var(--color-primary)" }}>
                    {branding.logoUrl && brandLogoUrl && <img src={brandLogoUrl} alt="" className="h-5 w-5 rounded object-contain" />}
                    {branding.schoolName || "School name"} · {label}
                  </div>
                  <div className="space-y-1 p-3 text-xs text-[var(--color-text)]">
                    {(selectedTemplateDraft?.[side] || []).filter((field) => selectedTemplateDraft?.visibleFields?.[field] !== false).map((field) => {
                      if (field === "photo") return <p key={field} className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-[10px]">Photo</p>;
                      const fieldLabel = CARD_FIELDS.find(([key]) => key === field)?.[1] || field;
                      return <p key={field} className={field === "name" ? "font-semibold" : ""}>{fieldLabel}: {previewValues[field] || "—"}</p>;
                    })}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-center text-xs text-muted">A4 sheets fit 10 cards per page with crop marks.</p>
          </PremiumCard>
        </div>
      )}

      <DetailDrawer visible={Boolean(active)} onHide={closeRecord} title={active?.fields?.name || "ID card"} status={active?.status} ariaLabel="ID card details" actions={active && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => downloadCard(active)}><FiDownload aria-hidden="true" /> PDF</Button>
          {canEdit && active.status !== "lost" && <Button variant="outline" onClick={() => setStatus("lost")}>Mark lost</Button>}
          {canCreate && <Button onClick={() => setReissueOpen(true)}>Reissue</Button>}
        </div>
      )}>
        {active && <div className="space-y-4 p-4 sm:p-5">
          <PremiumCard className="space-y-2 text-sm">
            <p><strong>Card number:</strong> {active.cardNumber}</p>
            <p><strong>Member type:</strong> {active.memberType}</p>
            <p><strong>Valid until:</strong> {active.validUntil ? new Date(active.validUntil).toLocaleDateString() : "—"}</p>
          </PremiumCard>
          {canEdit && <PremiumCard className="space-y-3">
            <h3 className="font-semibold text-[var(--color-text)]">Card photo</h3>
            <label className="text-sm text-muted">Upload a JPG, PNG, or WebP image (max 2 MB)<input className="mt-2 block w-full text-sm" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadPhoto} /></label>
          </PremiumCard>}
        </div>}
      </DetailDrawer>

      <FormDialog visible={templateOpen} onHide={() => setTemplateOpen(false)} title="Create ID card template" onSubmit={createTemplate} saving={saving} submitLabel="Create template">
        <Select label="Member type" value={memberType} onChange={(event) => setMemberType(event.target.value)}><option value="student">Student</option><option value="staff">Staff</option></Select>
      </FormDialog>
      <FormDialog visible={reissueOpen} onHide={() => setReissueOpen(false)} title="Reissue ID card" subtitle="The current card will be marked replaced." onSubmit={reissue} saving={saving} submitLabel="Issue replacement">
        <div className="md:col-span-2"><Input label="Reason for reissue" required value={reissueReason} onChange={(event) => setReissueReason(event.target.value)} maxLength={500} /></div>
      </FormDialog>
    </div>
  );
}
