import { useCallback, useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import * as XLSX from "xlsx";
import { useSearchParams } from "react-router-dom";
import {
  FiCalendar,
  FiCheckCircle,
  FiDownload,
  FiFileText,
  FiPlus,
  FiUpload,
  FiUsers,
} from "react-icons/fi";
import API from "../services/api";
import AdmissionsStaffSelect from "../components/AdmissionsStaffSelect";
import {
  Button,
  DetailDrawer,
  FormDialog,
  Input,
  NameInput,
  PageHeader,
  PremiumCard,
  PremiumDataTable,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
} from "../components/UI";
import { notify } from "../utils/toast.jsx";

const stages = [
  "New", "Contacted", "Visit scheduled", "Applied", "Documents pending",
  "Test or interview", "Approved", "Waitlisted", "Rejected", "Admitted", "Lost",
];
const sources = ["walk-in", "phone", "website", "referral", "social media", "other"];
const tabs = [
  { value: "enquiries", label: "Enquiries" },
  { value: "applications", label: "Applications" },
  { value: "followups", label: "Follow-ups" },
  { value: "reports", label: "Reports" },
  { value: "settings", label: "Settings" },
];
const blankEnquiry = {
  childName: "",
  dateOfBirth: "",
  gender: "other",
  classApplyingFor: "",
  parentName: "",
  phone: "",
  email: "",
  source: "walk-in",
  notes: "",
  assignedTo: "",
};
const errorText = (error) => error.response?.data?.message || "Unable to load Admissions. Please retry.";
const className = (item) => `${item?.className || "Class"}${item?.section ? `-${item.section}` : ""}`;
const selectOptions = (values) => values.map((value) => <option key={value} value={value}>{value}</option>);

export default function AdmissionsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get("application") ? "applications" : "enquiries");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [enquiries, setEnquiries] = useState([]);
  const [applications, setApplications] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [classes, setClasses] = useState([]);
  const [staff, setStaff] = useState([]);
  const [overview, setOverview] = useState({});
  const [reports, setReports] = useState({});
  const [settings, setSettings] = useState(null);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(10);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [showEnquiryDialog, setShowEnquiryDialog] = useState(false);
  const [showFollowUpDialog, setShowFollowUpDialog] = useState(false);
  const [showAdmitDialog, setShowAdmitDialog] = useState(false);
  const [showApplicationDialog, setShowApplicationDialog] = useState(false);
  const [enquiryForm, setEnquiryForm] = useState(blankEnquiry);
  const [followUpForm, setFollowUpForm] = useState({ dueAt: "", note: "", assignedTo: "" });
  const [admitForm, setAdmitForm] = useState({ classId: "", rollNumber: "", createParentPortalAccount: false, createStudentPortalAccount: false, capacityOverrideReason: "", initialFee: { optionIds: [], dueDate: "", discountType: "fixed", discountValue: "", concessionReason: "" } });
  const [applicationForm, setApplicationForm] = useState({ childName: "", dateOfBirth: "", gender: "other", classApplyingFor: "", parentName: "", parentPhone: "", parentEmail: "", previousSchool: "", siblingStudentId: "", address: { line1: "", line2: "", city: "", state: "", country: "", pincode: "" } });
  const [siblingSearch, setSiblingSearch] = useState("");
  const [siblings, setSiblings] = useState([]);
  const [activeEnquiry, setActiveEnquiry] = useState(null);
  const [activeApplication, setActiveApplication] = useState(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("");
  const [csvPreview, setCsvPreview] = useState(null);
  const [csvRows, setCsvRows] = useState([]);
  const [uploading, setUploading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(rows),
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(stageFilter ? { stage: stageFilter } : {}),
        ...(sourceFilter ? { source: sourceFilter } : {}),
      });
      const [overviewResponse, enquiryResponse, applicationResponse, followUpResponse, classResponse, staffResponse, reportResponse, settingsResponse] = await Promise.all([
        API.get("/admissions/overview"),
        API.get(`/admissions/enquiries?${params}`),
        API.get("/admissions/applications"),
        API.get("/admissions/follow-ups"),
        API.get("/admissions/classes"),
        API.get("/admissions/staff"),
        API.get("/admissions/reports"),
        API.get("/admissions/settings"),
      ]);
      setOverview(overviewResponse.data.data || {});
      setEnquiries(enquiryResponse.data.data || []);
      setTotal(Number(enquiryResponse.data.pagination?.total) || 0);
      setApplications(applicationResponse.data.data || []);
      setFollowUps(followUpResponse.data.data || []);
      setClasses(classResponse.data.data || []);
      setStaff(staffResponse.data.data || []);
      setReports(reportResponse.data.data || {});
      setSettings(settingsResponse.data.data || null);
    } catch (loadError) {
      setError(errorText(loadError));
    } finally {
      setLoading(false);
    }
  }, [page, rows, search, stageFilter, sourceFilter]);

  useEffect(() => {
    const timer = window.setTimeout(loadData, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  const activeClasses = useMemo(() => classes.map((item) => ({
    value: item._id,
    label: `${className(item)}${item.capacity == null ? "" : ` · ${item.enrolled}/${item.capacity}`}`,
  })), [classes]);
  const classAdmissionFees = useMemo(() => (settings?.admissionFeeOptions || []).filter((option) =>
    !option.classId || String(option.classId) === String(admitForm.classId)), [settings, admitForm.classId]);
  const selectedAdmissionFees = classAdmissionFees.filter((option) =>
    (admitForm.initialFee.optionIds || []).includes(String(option._id)));
  const admissionFeeSubtotal = selectedAdmissionFees.reduce((sum, option) => sum + Number(option.amount || 0), 0);
  const concessionAmount = Number(admitForm.initialFee.discountValue || 0);
  const invoiceTotal = Math.max(0, admissionFeeSubtotal - (
    admitForm.initialFee.discountType === "percent"
      ? admissionFeeSubtotal * Math.min(100, concessionAmount) / 100
      : Math.min(admissionFeeSubtotal, concessionAmount)
  ));

  const submitEnquiry = async () => {
    setSaving(true);
    try {
      await API.post("/admissions/enquiries", enquiryForm);
      notify.success("Enquiry created.");
      setShowEnquiryDialog(false);
      setEnquiryForm(blankEnquiry);
      await loadData();
      return true;
    } catch (saveError) {
      notify.error(errorText(saveError));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openEnquiry = useCallback((item) => {
    setTab("enquiries");
    const next = new URLSearchParams(searchParams);
    next.delete("application");
    next.set("enquiry", String(item?._id || item?.enquiryId?._id || item?.enquiryId || item));
    setSearchParams(next);
  }, [searchParams, setSearchParams]);

  const openApplication = useCallback((item) => {
    setTab("applications");
    const next = new URLSearchParams(searchParams);
    next.delete("enquiry");
    next.set("application", String(item?._id || item));
    setSearchParams(next);
  }, [searchParams, setSearchParams]);

  const closeDetails = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete("enquiry");
    next.delete("application");
    setSearchParams(next);
  }, [searchParams, setSearchParams]);

  const loadEnquiry = useCallback(async (id) => {
    try {
      const response = await API.get(`/admissions/enquiries/${id}`);
      setActiveEnquiry(response.data.data);
      setActiveApplication(null);
    } catch (loadError) {
      notify.error(errorText(loadError));
    }
  }, []);

  const loadApplication = useCallback(async (id) => {
    try {
      const response = await API.get(`/admissions/applications/${id}`);
      setActiveApplication(response.data.data);
      setActiveEnquiry(null);
    } catch (loadError) {
      notify.error(errorText(loadError));
      closeDetails();
    }
  }, [closeDetails]);

  useEffect(() => {
    const enquiryId = searchParams.get("enquiry");
    const applicationId = searchParams.get("application");
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      if (enquiryId) loadEnquiry(enquiryId);
      else if (applicationId) loadApplication(applicationId);
      else {
        setActiveEnquiry(null);
        setActiveApplication(null);
      }
    });
    return () => { active = false; };
  }, [searchParams, loadEnquiry, loadApplication]);

  const changeStage = async (nextStage) => {
    if (!activeEnquiry) return;
    try {
      const payload = {
        stage: nextStage,
        ...(note ? { note } : {}),
        ...(["Visit scheduled", "Test or interview"].includes(nextStage) && eventDate ? { eventDate, eventTime } : {}),
      };
      await API.put(`/admissions/enquiries/${activeEnquiry._id}`, payload);
      setNote("");
      setEventDate("");
      setEventTime("");
      notify.success("Admissions stage updated.");
      await Promise.all([loadData(), loadEnquiry(activeEnquiry._id)]);
    } catch (saveError) {
      notify.error(errorText(saveError));
    }
  };

  const addNote = async (event) => {
    event.preventDefault();
    if (!activeEnquiry || !note.trim()) return;
    try {
      await API.post(`/admissions/enquiries/${activeEnquiry._id}/notes`, { note });
      setNote("");
      await loadEnquiry(activeEnquiry._id);
      notify.success("Note added.");
    } catch (saveError) {
      notify.error(errorText(saveError));
    }
  };

  const createApplication = async () => {
    if (!activeEnquiry) return;
    setApplicationForm({
      childName: activeEnquiry.childName,
      dateOfBirth: String(activeEnquiry.dateOfBirth || "").slice(0, 10),
      gender: activeEnquiry.gender || "other",
      classApplyingFor: activeEnquiry.classApplyingFor?._id || activeEnquiry.classApplyingFor || "",
      parentName: activeEnquiry.parentName,
      parentPhone: activeEnquiry.phone,
      parentEmail: activeEnquiry.email || "",
      previousSchool: "",
      siblingStudentId: "",
      address: { line1: "", line2: "", city: "", state: "", country: "", pincode: "" },
    });
    setShowApplicationDialog(true);
  };

  const submitApplication = async () => {
    if (!activeEnquiry) return false;
    try {
      const response = await API.post(`/admissions/enquiries/${activeEnquiry._id}/application`, applicationForm);
      openApplication(response.data.data);
      setShowApplicationDialog(false);
      notify.success("Application created.");
      await loadData();
      return true;
    } catch (saveError) {
      notify.error(errorText(saveError));
      return false;
    }
  };

  const submitFollowUp = async () => {
    if (!activeEnquiry) return false;
    setSaving(true);
    try {
      await API.post(`/admissions/enquiries/${activeEnquiry._id}/follow-ups`, followUpForm);
      setShowFollowUpDialog(false);
      setFollowUpForm({ dueAt: "", note: "", assignedTo: "" });
      notify.success("Follow-up scheduled.");
      await loadData();
      await loadEnquiry(activeEnquiry._id);
      return true;
    } catch (saveError) {
      notify.error(errorText(saveError));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const markFollowUpDone = async (item) => {
    try {
      await API.patch(`/admissions/follow-ups/${item._id}`, { done: true });
      notify.success("Follow-up marked done.");
      await loadData();
    } catch (saveError) {
      notify.error(errorText(saveError));
    }
  };

  const submitAdmission = async () => {
    if (!activeApplication) return false;
    setSaving(true);
    try {
      const response = await API.post(`/admissions/applications/${activeApplication._id}/admit`, admitForm);
      setShowAdmitDialog(false);
      notify.success(response.data.data?.alreadyAdmitted ? "This application was already admitted." : "Applicant admitted.");
      setActiveApplication(null);
      await loadData();
      return true;
    } catch (saveError) {
      if (saveError.response?.data?.code === "POSSIBLE_DUPLICATE") {
        const proceed = window.confirm(`${errorText(saveError)} Continue admission?`);
        if (proceed) {
          try {
            const response = await API.post(`/admissions/applications/${activeApplication._id}/admit`, { ...admitForm, confirmDuplicate: true });
            setShowAdmitDialog(false);
            notify.success(response.data.data?.alreadyAdmitted ? "This application was already admitted." : "Applicant admitted.");
            await loadData();
            return true;
          } catch (confirmError) {
            notify.error(errorText(confirmError));
            return false;
          }
        }
        return false;
      }
      notify.error(errorText(saveError));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveSettings = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await API.put("/admissions/settings", {
        publicEnquiryEnabled: settings.publicEnquiryEnabled,
        admissionNumberPrefix: settings.admissionNumberPrefix,
        admissionFeeOptions: settings.admissionFeeOptions || [],
      });
      notify.success("Admissions settings saved.");
      await loadData();
    } catch (saveError) {
      notify.error(errorText(saveError));
    } finally {
      setSaving(false);
    }
  };

  const updateFeeOption = (index, updates) => {
    setSettings((current) => ({
      ...current,
      admissionFeeOptions: current.admissionFeeOptions.map((item, currentIndex) =>
        currentIndex === index ? { ...item, ...updates } : item),
    }));
  };

  const saveCapacity = async (classId, capacity) => {
    try {
      await API.put(`/admissions/seats/${classId}`, { capacity: Number(capacity) });
      notify.success("Seat capacity saved.");
      await loadData();
    } catch (saveError) {
      notify.error(errorText(saveError));
    }
  };

  const readCsv = async (file) => {
    if (!file) return;
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: "" });
      const mapped = rawRows.map((row) => {
        const normalized = Object.fromEntries(Object.entries(row).map(([key, value]) => [String(key).trim().toLowerCase().replace(/[\s_-]+/g, ""), String(value).trim()]));
        const selectedClass = classes.find((item) => className(item).toLowerCase() === String(normalized.class || normalized.classapplyingfor || "").toLowerCase());
        return {
          childName: normalized.childname || "",
          dateOfBirth: normalized.dateofbirth || "",
          gender: (normalized.gender || "other").toLowerCase(),
          classApplyingFor: selectedClass?._id || "",
          parentName: normalized.parentname || "",
          phone: normalized.phone || normalized.parentphone || "",
          email: normalized.email || normalized.parentemail || "",
          source: (normalized.source || "other").toLowerCase(),
        };
      });
      if (!mapped.length || mapped.length > 500) throw new Error("CSV must contain between 1 and 500 enquiry rows.");
      setCsvRows(mapped);
      const response = await API.post("/admissions/enquiries/import/preview", { rows: mapped });
      setCsvPreview(response.data.data || []);
    } catch (readError) {
      notify.error(readError.response?.data?.message || readError.message || "Unable to preview CSV.");
      setCsvRows([]);
      setCsvPreview(null);
    }
  };

  const importCsv = async () => {
    setUploading(true);
    try {
      const response = await API.post("/admissions/enquiries/import", { rows: csvRows });
      const created = Number(response.data.data?.created) || 0;
      notify.success(`${created} enquiry${created === 1 ? "" : "ies"} imported.`);
      if (response.data.data?.errors?.length) notify.error(`${response.data.data.errors.length} rows were skipped.`);
      setCsvRows([]);
      setCsvPreview(null);
      await loadData();
    } catch (importError) {
      notify.error(errorText(importError));
    } finally {
      setUploading(false);
    }
  };

  const exportReports = () => {
    const rowsToExport = [
      ...(reports.funnel || []).map((item) => ({ Type: "Funnel", Label: item.stage, Count: item.count })),
      ...(reports.bySource || []).map((item) => ({ Type: "Source", Label: item._id || "Other", Count: item.count })),
      ...(reports.byClass || []).map((item) => ({ Type: "Class", Label: `${item.className || "Class"}-${item.section || ""}`, Count: item.count })),
      ...(reports.byMonth || []).map((item) => ({ Type: "Month", Label: `${item._id.month}/${item._id.year}`, Count: item.count })),
      ...(reports.staffFollowUps || []).map((item) => ({ Type: "Staff follow-ups", Label: item.name || "Unassigned", Count: `${item.done}/${item.total} done` })),
      ...(reports.seatFill || []).map((item) => ({ Type: "Seat fill", Label: className(item), Count: `${item.admitted}/${item.capacity ?? "unlimited"}` })),
    ];
    const worksheet = XLSX.utils.json_to_sheet(rowsToExport);
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "admissions-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const searchSiblings = async (value) => {
    setSiblingSearch(value);
    if (value.trim().length < 2) {
      setSiblings([]);
      return;
    }
    try {
      const response = await API.get(`/admissions/siblings?search=${encodeURIComponent(value.trim())}`);
      setSiblings(response.data.data || []);
    } catch (searchError) {
      notify.error(errorText(searchError));
    }
  };

  const downloadDocument = async (documentId, fileName) => {
    try {
      const response = await API.get(`/admissions/applications/${activeApplication._id}/documents/${documentId}`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      notify.error(errorText(downloadError));
    }
  };

  const loadPage = (event) => {
    setPage(Math.floor(event.first / event.rows) + 1);
    setRows(event.rows);
  };

  const enquiryColumns = [
    { field: "childName", header: "Child", body: (item) => <button type="button" className="font-semibold text-primary-700 hover:underline" onClick={() => openEnquiry(item)}>{item.childName}</button> },
    { field: "parentName", header: "Parent / guardian" },
    { field: "phone", header: "Phone" },
    { field: "classApplyingFor", header: "Class", body: (item) => className(item.classApplyingFor) },
    { field: "source", header: "Source" },
    { field: "stage", header: "Stage", body: (item) => <StatusBadge>{item.stage}</StatusBadge> },
    { field: "updatedAt", header: "Updated", body: (item) => new Date(item.updatedAt).toLocaleDateString() },
  ];
  const applicationColumns = [
    { field: "childName", header: "Applicant", body: (item) => item.childName },
    { field: "parentName", header: "Parent / guardian" },
    { field: "classApplyingFor", header: "Applying for", body: (item) => className(item.classApplyingFor) },
    { field: "status", header: "Status", body: (item) => <StatusBadge>{item.status}</StatusBadge> },
    { field: "createdAt", header: "Received", body: (item) => new Date(item.createdAt).toLocaleDateString() },
  ];
  const followUpColumns = [
    { field: "enquiryId", header: "Applicant", body: (item) => item.enquiryId?.childName || "Enquiry" },
    { field: "dueAt", header: "Due", body: (item) => new Date(item.dueAt).toLocaleString() },
    { field: "note", header: "Note" },
    { field: "assignedTo", header: "Assigned to", body: (item) => item.assignedTo?.name || "Unassigned" },
    { field: "actions", header: "Action", body: (item) => <Button size="sm" variant="outline" onClick={() => markFollowUpDone(item)}>Mark done</Button> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admissions"
        description="Track enquiries, applications, follow-ups, and seat availability."
        breadcrumbs={["People", "Admissions"]}
        actions={<Button onClick={() => { setEnquiryForm(blankEnquiry); setShowEnquiryDialog(true); }}><FiPlus aria-hidden="true" /> Add enquiry</Button>}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="New enquiries" value={overview.byStage?.New || 0} icon={<FiUsers />} loading={loading} />
        <StatCard label="Follow-ups due today" value={overview.followUpsDueToday || 0} icon={<FiCalendar />} loading={loading} />
        <StatCard label="Applied this year" value={overview.byStage?.Applied || 0} icon={<FiFileText />} loading={loading} />
        <StatCard label="Admitted this year" value={overview.admittedThisYear || 0} icon={<FiCheckCircle />} loading={loading} />
      </div>

      <Tabs tabs={tabs} value={tab} onChange={(value) => { setTab(value); closeDetails(); }} />

      {tab === "enquiries" && (
        <div className="space-y-5">
          <PremiumDataTable
            title="Enquiries"
            subtitle={`${overview.enquiriesThisYear || 0} enquiries received this year`}
            columns={enquiryColumns}
            data={enquiries}
            loading={loading}
            error={error}
            onRetry={loadData}
            searchValue={search}
            onSearchChange={(value) => { setPage(1); setSearch(value); }}
            totalRecords={total}
            first={(page - 1) * rows}
            rows={rows}
            lazy
            onPage={loadPage}
            permissionModule="admissions"
            hideExport
            filters={(
              <>
                <Select aria-label="Filter by stage" value={stageFilter} onChange={(event) => { setPage(1); setStageFilter(event.target.value); }}>
                  <option value="">All stages</option>{selectOptions(stages)}
                </Select>
                <Select aria-label="Filter by source" value={sourceFilter} onChange={(event) => { setPage(1); setSourceFilter(event.target.value); }}>
                  <option value="">All sources</option>{selectOptions(sources)}
                </Select>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-control border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2 text-sm text-[var(--color-text)]">
                  <FiUpload aria-hidden="true" /> Import CSV
                  <input className="sr-only" type="file" accept=".csv,text/csv" onChange={(event) => readCsv(event.target.files?.[0])} />
                </label>
              </>
            )}
            emptyTitle="No enquiries yet"
            emptyMessage="New enquiries will appear here."
            rowActions={{ view: openEnquiry, canEdit: () => false, canDelete: () => false }}
          />
          {csvPreview && (
            <PremiumCard className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="font-semibold text-[var(--color-text)]">CSV import preview</h2><p className="mt-1 text-sm text-muted">{csvPreview.filter((item) => item.valid).length} valid of {csvPreview.length} rows</p></div>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => { setCsvPreview(null); setCsvRows([]); }}>Cancel</Button>
                  <Button onClick={importCsv} loading={uploading} disabled={!csvPreview.some((item) => item.valid)}>Import valid rows</Button>
                </div>
              </div>
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-left text-sm"><thead><tr><th className="p-2">Row</th><th className="p-2">Child</th><th className="p-2">Parent</th><th className="p-2">Validation</th></tr></thead><tbody>
                  {csvPreview.map((item) => <tr key={item.row} className="border-t border-[var(--color-border)]"><td className="p-2">{item.row}</td><td className="p-2">{item.childName || "—"}</td><td className="p-2">{item.parentName || "—"}</td><td className="p-2">{item.valid ? <StatusBadge>Valid</StatusBadge> : <span className="text-danger">{item.message}</span>}</td></tr>)}
                </tbody></table>
              </div>
            </PremiumCard>
          )}
          {activeEnquiry && (
            <DetailDrawer
              visible
              onHide={closeDetails}
              title={activeEnquiry.childName}
              status={activeEnquiry.stage}
              ariaLabel="enquiry details"
                actions={<><Button variant="outline" onClick={() => setShowFollowUpDialog(true)}>Schedule follow-up</Button><Button onClick={createApplication}>Convert to application</Button></>}
            >
              <div className="space-y-5 p-5">
                <p className="text-sm text-muted">{activeEnquiry.parentName} · {activeEnquiry.phone} · {className(activeEnquiry.classApplyingFor)}</p>
                {activeEnquiry.message && <p className="rounded-lg bg-[var(--color-app-bg)] p-3 text-sm text-[var(--color-text)]">{activeEnquiry.message}</p>}
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="space-y-3">
                  <Select label="Stage" value={activeEnquiry.stage} onChange={(event) => changeStage(event.target.value)}>
                    {selectOptions(stages)}
                  </Select>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input label="Visit / test date (optional)" type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} />
                    <Input label="Visit / test time (optional)" type="time" value={eventTime} onChange={(event) => setEventTime(event.target.value)} />
                  </div>
                  <form onSubmit={addNote} className="flex gap-2">
                    <Input aria-label="Add timeline note" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Add a note to the timeline" maxLength={1000} />
                    <Button type="submit" variant="outline">Add note</Button>
                  </form>
                </div>
                <div aria-label="Enquiry timeline" className="admissions-timeline space-y-3 overflow-y-auto rounded-lg border border-[var(--color-border)] p-4">
                  {[...(activeEnquiry.stageHistory || [])].reverse().map((entry) => (
                    <div key={entry._id} className="border-l-2 border-[var(--color-accent)] pl-3">
                      <p className="text-sm font-semibold text-[var(--color-text)]">{entry.note || `${entry.from || "Created"}${entry.from ? ` → ${entry.to}` : ""}`}</p>
                      <p className="mt-1 text-xs text-muted">{new Date(entry.changedAt).toLocaleString()}</p>
                    </div>
                  ))}
                  {activeEnquiry.followUps?.map((item) => <div key={item._id} className="border-l-2 border-warning pl-3"><p className="text-sm font-medium">Follow-up · {new Date(item.dueAt).toLocaleString()}</p><p className="text-xs text-muted">{item.note}</p></div>)}
                  </div>
                </div>
              </div>
            </DetailDrawer>
          )}
        </div>
      )}

      {tab === "applications" && (
        <div className="space-y-5">
          <PremiumDataTable
            title="Applications"
            columns={applicationColumns}
            data={applications}
            loading={loading}
            error={error}
            onRetry={loadData}
            permissionModule="admissions"
            hideExport
            emptyTitle="No applications"
            emptyMessage="Convert an enquiry to start an application."
            rowActions={{ view: openApplication, canEdit: () => false, canDelete: () => false }}
          />
          {activeApplication && (
            <DetailDrawer
              visible
              onHide={closeDetails}
              title={activeApplication.childName}
              status={activeApplication.status}
              ariaLabel="application details"
              actions={activeApplication.status === "approved" ? <Button onClick={() => {
                const classId = activeApplication.classApplyingFor?._id || "";
                const classFees = (settings?.admissionFeeOptions || []).filter((option) => !option.classId || String(option.classId) === String(classId));
                setAdmitForm({
                  ...admitForm,
                  classId,
                  initialFee: {
                    optionIds: classFees.filter((option) => option.required !== false).map((option) => String(option._id)),
                    dueDate: "",
                    discountType: "fixed",
                    discountValue: "",
                    concessionReason: "",
                  },
                });
                setShowAdmitDialog(true);
              }}>Admit</Button> : null}
            >
              <div className="space-y-4 p-5">
                <p className="text-sm text-muted">{activeApplication.parentName} · {activeApplication.parentPhone} · Documents: {(activeApplication.documents || []).length}</p>
                <AdmissionsStaffSelect
                  staff={staff}
                  label="Assigned staff"
                  value={activeApplication.assignedTo?._id || activeApplication.assignedTo || ""}
                  onChange={async (assignedTo) => {
                    try {
                      const response = await API.put(`/admissions/applications/${activeApplication._id}`, { assignedTo });
                      setActiveApplication({ ...activeApplication, assignedTo: response.data.data.assignedTo });
                      await loadData();
                    } catch (saveError) { notify.error(errorText(saveError)); }
                  }}
                  emptyLabel="Unassigned"
                />
                <div className="flex flex-wrap items-center gap-2">
                <label className="cursor-pointer rounded-control border border-[var(--color-border)] px-3 py-2 text-sm">
                  Upload documents
                  <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" className="sr-only" onChange={async (event) => {
                    if (!event.target.files?.length) return;
                    const formData = new FormData();
                    [...event.target.files].forEach((file) => formData.append("documents", file));
                    try {
                      await API.post(`/admissions/applications/${activeApplication._id}/documents`, formData);
                      notify.success("Documents uploaded privately.");
                      await loadData();
                    } catch (uploadError) { notify.error(errorText(uploadError)); }
                  }} />
                </label>
                {(activeApplication.documents || []).map((doc) => <Button key={doc._id} size="sm" variant="ghost" onClick={() => downloadDocument(doc._id, doc.originalName)}>{doc.originalName}</Button>)}
                {["birth_certificate", "transfer_certificate", "photo", "address_proof"].map((kind) => <label key={kind} className="flex items-center gap-1 text-xs text-muted"><input type="checkbox" checked={Boolean(activeApplication.documentChecklist?.[kind])} onChange={(event) => setActiveApplication({ ...activeApplication, documentChecklist: { ...activeApplication.documentChecklist, [kind]: event.target.checked } })} />{kind.replace(/_/g, " ")}</label>)}
                <Button size="sm" variant="outline" onClick={async () => {
                  try {
                    await API.put(`/admissions/applications/${activeApplication._id}`, { documentChecklist: activeApplication.documentChecklist });
                    notify.success("Document checklist saved.");
                  } catch (saveError) { notify.error(errorText(saveError)); }
                }}>Save checklist</Button>
                </div>
              </div>
            </DetailDrawer>
          )}
        </div>
      )}

      {tab === "followups" && (
        <PremiumDataTable
          title="Open follow-ups"
          subtitle="Due and overdue reminders for admissions staff."
          columns={followUpColumns}
          data={followUps}
          loading={loading}
          error={error}
          onRetry={loadData}
          permissionModule="admissions"
          hideExport
          emptyTitle="No open follow-ups"
          emptyMessage="Scheduled follow-ups will appear here."
          rowActions={{ view: (item) => openEnquiry(item.enquiryId), canEdit: () => false, canDelete: () => false }}
        />
      )}

      {tab === "reports" && (
        <div className="space-y-5">
          <div className="flex justify-end"><Button variant="outline" onClick={exportReports}><FiDownload aria-hidden="true" /> Export funnel</Button></div>
          <PremiumCard>
            <h2 className="mb-4 text-lg font-semibold text-[var(--color-text)]">Admissions funnel <span className="ml-2 text-sm font-normal text-muted">Conversion: {reports.conversionRate || 0}%</span></h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{(reports.funnel || []).map((item) => <div key={item.stage} className="rounded-lg border border-[var(--color-border)] p-4"><p className="text-sm text-muted">{item.stage}</p><p className="mt-1 text-2xl font-bold text-[var(--color-text)]">{item.count}</p></div>)}</div>
          </PremiumCard>
          <div className="grid gap-5 xl:grid-cols-2">
            <PremiumCard><h2 className="mb-4 text-lg font-semibold text-[var(--color-text)]">By source</h2>{(reports.bySource || []).map((item) => <p key={item._id} className="flex justify-between border-b border-[var(--color-border)] py-2 text-sm"><span>{item._id || "Other"}</span><strong>{item.count}</strong></p>)}</PremiumCard>
            <PremiumCard><h2 className="mb-4 text-lg font-semibold text-[var(--color-text)]">Seat fill by class</h2>{(reports.seatFill || []).map((item) => <p key={item._id} className="flex justify-between border-b border-[var(--color-border)] py-2 text-sm"><span>{className(item)}</span><strong>{item.admitted}{item.capacity == null ? "" : ` / ${item.capacity}`}</strong></p>)}</PremiumCard>
          </div>
        </div>
      )}

      {tab === "settings" && settings && (
        <div className="grid gap-5 xl:grid-cols-2">
          <PremiumCard>
            <h2 className="mb-4 text-lg font-semibold text-[var(--color-text)]">Admissions settings</h2>
            <form className="space-y-4" onSubmit={saveSettings}>
              <Input label="Admission number prefix" value={settings.admissionNumberPrefix || ""} onChange={(event) => setSettings({ ...settings, admissionNumberPrefix: event.target.value })} maxLength={20} />
              <label className="flex items-center gap-3 text-sm text-[var(--color-text)]"><input type="checkbox" checked={Boolean(settings.publicEnquiryEnabled)} onChange={(event) => setSettings({ ...settings, publicEnquiryEnabled: event.target.checked })} /> Enable public enquiry form</label>
              <Button type="submit" loading={saving}>Save settings</Button>
            </form>
            {settings.publicUrl && settings.publicEnquiryEnabled && <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-[var(--color-border)] pt-5"><div><p className="text-sm font-semibold text-[var(--color-text)]">Public enquiry link</p><a className="mt-1 block break-all text-sm text-primary-700 underline" href={settings.publicUrl} target="_blank" rel="noreferrer">{settings.publicUrl}</a></div><QRCodeSVG value={settings.publicUrl} size={112} aria-label="QR code for the public enquiry form" /></div>}
          </PremiumCard>
          <PremiumCard>
            <h2 className="mb-4 text-lg font-semibold text-[var(--color-text)]">Class seat capacity</h2>
            <div className="space-y-3">{classes.map((item) => <SeatCapacityRow key={item._id} item={item} onSave={saveCapacity} />)}</div>
          </PremiumCard>
          <PremiumCard className="xl:col-span-2">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[var(--color-text)]">Admission fee structures</h2>
                <p className="mt-1 text-sm text-muted">Fees for {settings.academicYear?.name || "the current academic year"}.</p>
                <p className="mt-1 text-sm text-muted">These fees are added to the first invoice when you admit a student.</p>
                <p className="mt-1 text-sm text-muted">Registration fees can also be invoiced when an application is created.</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setSettings({ ...settings, admissionFeeOptions: [...(settings.admissionFeeOptions || []), { name: "", amount: 0, description: "", classId: classes[0]?._id || "", required: true }] })}><FiPlus aria-hidden="true" /> Add fee item</Button>
            </div>
            <div className="space-y-3">
              {(settings.admissionFeeOptions || []).map((option, index) => (
                <div key={option._id || `new-${index}`} className="grid gap-3 rounded-lg border border-[var(--color-border)] p-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_150px_1fr_auto]">
                  <Select aria-label="Fee class" value={option.classId || ""} onChange={(event) => updateFeeOption(index, { classId: event.target.value })}>
                    <option value="">All classes</option>{classes.map((item) => <option key={item._id} value={item._id}>{className(item)}</option>)}
                  </Select>
                  <Input aria-label="Fee item name" value={option.name} onChange={(event) => updateFeeOption(index, { name: event.target.value })} placeholder="Registration fee" />
                  <Input aria-label="Fee item amount" type="number" min="0" value={option.amount} onChange={(event) => updateFeeOption(index, { amount: event.target.value })} />
                  <Input aria-label="Fee item description" value={option.description || ""} onChange={(event) => updateFeeOption(index, { description: event.target.value })} placeholder="Description (optional)" />
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-col gap-1">
                      <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={option.required !== false} onChange={(event) => updateFeeOption(index, { required: event.target.checked })} /> Required</label>
                      {option.name.trim().toLowerCase() === "registration fee" && (
                        <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={option.invoiceOnApplication === true} onChange={(event) => updateFeeOption(index, { invoiceOnApplication: event.target.checked })} /> Invoice when application is created</label>
                      )}
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setSettings({ ...settings, admissionFeeOptions: settings.admissionFeeOptions.filter((_item, current) => current !== index) })}>Remove</Button>
                  </div>
                </div>
              ))}
            </div>
          </PremiumCard>
        </div>
      )}

      <FormDialog visible={showEnquiryDialog} onHide={() => setShowEnquiryDialog(false)} title="New enquiry" subtitle="Record a prospective student's details." onSubmit={submitEnquiry} saving={saving} submitLabel="Create enquiry">
        <NameInput label="Child name" required value={enquiryForm.childName} onChange={(event) => setEnquiryForm({ ...enquiryForm, childName: event.target.value })} />
        <Input label="Date of birth" type="date" required value={enquiryForm.dateOfBirth} onChange={(event) => setEnquiryForm({ ...enquiryForm, dateOfBirth: event.target.value })} />
        <Select label="Gender" value={enquiryForm.gender} onChange={(event) => setEnquiryForm({ ...enquiryForm, gender: event.target.value })}><option value="other">Other</option><option value="female">Female</option><option value="male">Male</option></Select>
        <Select label="Class applying for" required value={enquiryForm.classApplyingFor} onChange={(event) => setEnquiryForm({ ...enquiryForm, classApplyingFor: event.target.value })}><option value="">Choose class</option>{classes.map((item) => <option key={item._id} value={item._id}>{className(item)}</option>)}</Select>
        <NameInput label="Parent / guardian name" required value={enquiryForm.parentName} onChange={(event) => setEnquiryForm({ ...enquiryForm, parentName: event.target.value })} />
        <Input label="Parent phone" type="tel" required pattern="(?:\\+91)?[0-9]{10}" value={enquiryForm.phone} onChange={(event) => setEnquiryForm({ ...enquiryForm, phone: event.target.value })} />
        <Input label="Parent email" type="email" value={enquiryForm.email} onChange={(event) => setEnquiryForm({ ...enquiryForm, email: event.target.value })} />
        <Select label="Enquiry source" value={enquiryForm.source} onChange={(event) => setEnquiryForm({ ...enquiryForm, source: event.target.value })}>{selectOptions(sources)}</Select>
        <AdmissionsStaffSelect staff={staff} value={enquiryForm.assignedTo} onChange={(assignedTo) => setEnquiryForm({ ...enquiryForm, assignedTo })} emptyLabel="Unassigned" />
        <Input label="Notes" value={enquiryForm.notes} onChange={(event) => setEnquiryForm({ ...enquiryForm, notes: event.target.value })} className="md:col-span-2" />
      </FormDialog>

      <FormDialog visible={showFollowUpDialog} onHide={() => setShowFollowUpDialog(false)} title="Schedule follow-up" onSubmit={submitFollowUp} saving={saving} submitLabel="Schedule">
        <Input label="Date and time" type="datetime-local" required value={followUpForm.dueAt} onChange={(event) => setFollowUpForm({ ...followUpForm, dueAt: event.target.value })} />
        <AdmissionsStaffSelect staff={staff} value={followUpForm.assignedTo} onChange={(assignedTo) => setFollowUpForm({ ...followUpForm, assignedTo })} emptyLabel="Use enquiry assignee" />
        <Input label="Follow-up note" value={followUpForm.note} onChange={(event) => setFollowUpForm({ ...followUpForm, note: event.target.value })} className="md:col-span-2" />
      </FormDialog>

      <FormDialog visible={showApplicationDialog} onHide={() => setShowApplicationDialog(false)} title="Application form" subtitle="Review child and parent details and add application information." onSubmit={submitApplication} submitLabel="Create application">
        <NameInput label="Child name" required value={applicationForm.childName} onChange={(event) => setApplicationForm({ ...applicationForm, childName: event.target.value })} />
        <Input label="Date of birth" type="date" required value={applicationForm.dateOfBirth} onChange={(event) => setApplicationForm({ ...applicationForm, dateOfBirth: event.target.value })} />
        <Select label="Gender" value={applicationForm.gender} onChange={(event) => setApplicationForm({ ...applicationForm, gender: event.target.value })}><option value="other">Other</option><option value="female">Female</option><option value="male">Male</option></Select>
        <Select label="Class applying for" required value={applicationForm.classApplyingFor} onChange={(event) => setApplicationForm({ ...applicationForm, classApplyingFor: event.target.value })}><option value="">Choose class</option>{classes.map((item) => <option key={item._id} value={item._id}>{className(item)}</option>)}</Select>
        <NameInput label="Parent / guardian name" required value={applicationForm.parentName} onChange={(event) => setApplicationForm({ ...applicationForm, parentName: event.target.value })} />
        <Input label="Parent phone" required value={applicationForm.parentPhone} onChange={(event) => setApplicationForm({ ...applicationForm, parentPhone: event.target.value })} />
        <Input label="Parent email" type="email" value={applicationForm.parentEmail} onChange={(event) => setApplicationForm({ ...applicationForm, parentEmail: event.target.value })} />
        <Input label="Previous school" value={applicationForm.previousSchool} onChange={(event) => setApplicationForm({ ...applicationForm, previousSchool: event.target.value })} />
        <Input label="Address line 1" value={applicationForm.address.line1} onChange={(event) => setApplicationForm({ ...applicationForm, address: { ...applicationForm.address, line1: event.target.value } })} />
        <Input label="City" value={applicationForm.address.city} onChange={(event) => setApplicationForm({ ...applicationForm, address: { ...applicationForm.address, city: event.target.value } })} />
        <Input label="State" value={applicationForm.address.state} onChange={(event) => setApplicationForm({ ...applicationForm, address: { ...applicationForm.address, state: event.target.value } })} />
        <Input label="Postal code" value={applicationForm.address.pincode} onChange={(event) => setApplicationForm({ ...applicationForm, address: { ...applicationForm.address, pincode: event.target.value } })} />
        <Input label="Search sibling by name" value={siblingSearch} onChange={(event) => searchSiblings(event.target.value)} />
        <Select label="Existing sibling" value={applicationForm.siblingStudentId} onChange={(event) => setApplicationForm({ ...applicationForm, siblingStudentId: event.target.value })}><option value="">No sibling selected</option>{siblings.map((item) => <option key={item._id} value={item._id}>{item.userId?.name} · {item.admissionNo || "Student"}</option>)}</Select>
      </FormDialog>

      <FormDialog visible={showAdmitDialog} onHide={() => setShowAdmitDialog(false)} title="Admit applicant" subtitle="Creates the student, parent profile, and enrollment together." onSubmit={submitAdmission} saving={saving} submitLabel="Admit student">
        <Select label="Class" required value={admitForm.classId} onChange={(event) => {
          const classId = event.target.value;
          const classFees = (settings?.admissionFeeOptions || []).filter((option) => !option.classId || String(option.classId) === classId);
          setAdmitForm({
            ...admitForm,
            classId,
            initialFee: { ...admitForm.initialFee, optionIds: classFees.filter((option) => option.required !== false).map((option) => String(option._id)) },
          });
        }}><option value="">Choose class</option>{activeClasses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</Select>
        <Input label="Roll number" required value={admitForm.rollNumber} onChange={(event) => setAdmitForm({ ...admitForm, rollNumber: event.target.value })} maxLength={50} />
        {admitForm.classId && (
          <div className="space-y-3 rounded-lg border border-[var(--color-border)] p-3 md:col-span-2">
            <h3 className="font-semibold text-[var(--color-text)]">First invoice preview</h3>
            {!classAdmissionFees.length
              ? <p className="text-sm text-muted">No admission fee set for this class</p>
              : classAdmissionFees.map((option) => {
                const checked = (admitForm.initialFee.optionIds || []).includes(String(option._id));
                return (
                  <label key={option._id} className="flex items-center justify-between gap-3 text-sm text-[var(--color-text)]">
                    <span className="flex items-center gap-2">
                      <input type="checkbox" checked={checked} disabled={option.required !== false} onChange={(event) => {
                        const selected = new Set(admitForm.initialFee.optionIds || []);
                        if (event.target.checked) selected.add(String(option._id));
                        else selected.delete(String(option._id));
                        setAdmitForm({ ...admitForm, initialFee: { ...admitForm.initialFee, optionIds: [...selected] } });
                      }} />
                      {option.name}{option.required !== false ? " · Required" : ""}
                    </span>
                    <span>₹{Number(option.amount).toLocaleString()}</span>
                  </label>
                );
              })}
            {selectedAdmissionFees.length > 0 && (
              <>
                <Select label="Concession type" value={admitForm.initialFee.discountType} onChange={(event) => setAdmitForm({ ...admitForm, initialFee: { ...admitForm.initialFee, discountType: event.target.value } })}>
                  <option value="fixed">Fixed amount</option><option value="percent">Percentage</option>
                </Select>
                <Input label="Concession value" type="number" min="0" max={admitForm.initialFee.discountType === "percent" ? "100" : admissionFeeSubtotal} value={admitForm.initialFee.discountValue} onChange={(event) => setAdmitForm({ ...admitForm, initialFee: { ...admitForm.initialFee, discountValue: event.target.value } })} />
                {Number(admitForm.initialFee.discountValue) > 0 && <Input label="Concession reason (e.g. sibling)" required value={admitForm.initialFee.concessionReason} onChange={(event) => setAdmitForm({ ...admitForm, initialFee: { ...admitForm.initialFee, concessionReason: event.target.value } })} />}
                <p className="text-sm font-semibold text-[var(--color-text)]">Invoice total: ₹{invoiceTotal.toLocaleString()}</p>
                <Input label="Invoice due date" type="date" required value={admitForm.initialFee.dueDate} onChange={(event) => setAdmitForm({ ...admitForm, initialFee: { ...admitForm.initialFee, dueDate: event.target.value } })} />
              </>
            )}
          </div>
        )}
        <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={admitForm.createStudentPortalAccount} onChange={(event) => setAdmitForm({ ...admitForm, createStudentPortalAccount: event.target.checked })} /> Enable student portal login</label>
        <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={admitForm.createParentPortalAccount} onChange={(event) => setAdmitForm({ ...admitForm, createParentPortalAccount: event.target.checked })} /> Create parent portal account</label>
        <Input label="Branch Admin seat override reason (if required)" value={admitForm.capacityOverrideReason} onChange={(event) => setAdmitForm({ ...admitForm, capacityOverrideReason: event.target.value })} className="md:col-span-2" />
      </FormDialog>
    </div>
  );
}

function SeatCapacityRow({ item, onSave }) {
  const [value, setValue] = useState(item.capacity ?? "");
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)] pb-3">
      <div className="min-w-[150px] flex-1"><p className="text-sm font-medium text-[var(--color-text)]">{className(item)}</p><p className="text-xs text-muted">Enrolled: {item.enrolled}</p></div>
      <Input aria-label={`Seat capacity for ${className(item)}`} type="number" min="0" max="10000" value={value} onChange={(event) => setValue(event.target.value)} className="max-w-28" />
      <Button size="sm" variant="outline" onClick={() => onSave(item._id, value)}>Save</Button>
    </div>
  );
}
