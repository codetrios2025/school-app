import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { FaFileImport, FaKey, FaUsers } from "react-icons/fa";
import API from "../../services/api";
import DataImportModal from "../../components/DataImportModal";
import PageHeader from "../../components/UI/PageHeader";
import PremiumDataTable from "../../components/UI/PremiumDataTable";
import SecondaryButton from "../../components/UI/SecondaryButton";
import Select from "../../components/UI/Select";
import StatCard from "../../components/UI/StatCard";
import PortalAccountsResultDialog from "../../components/PortalAccountsResultDialog";
import { notify } from "../../utils/toast.jsx";
import { PersonCell, StatusBadge } from "../../components/UI/tableTemplates";
import Can from "../../components/Can";
import { usePermission } from "../../features/auth/permissions";

const studentImportColumns = [
  "admissionNo", "name", "email", "className", "section", "rollNumber",
  "gender", "dateOfBirth", "bloodGroup", "fatherName", "motherName",
  "parentName", "parentEmail", "contactNumber", "fatherContactNumber",
  "motherContactNumber", "guardianName", "guardianRelation",
  "guardianContactNumber", "emergencyContactName", "emergencyContactNumber",
  "emergencyContactRelation", "address.line1", "address.line2",
  "address.country", "address.state", "address.district", "address.city",
  "address.pincode", "category", "religion", "nationality", "aadhaarNumber",
  "apaarId", "pen", "srnNumber", "familyId", "status",
];
const studentImportRequiredColumns = [
  "admissionNo", "name", "email", "className", "section", "rollNumber",
  "gender", "dateOfBirth", "fatherName", "motherName", "contactNumber",
  "emergencyContactName", "emergencyContactNumber", "emergencyContactRelation",
  "address.line1", "address.country", "address.state", "address.district",
  "address.city", "address.pincode",
];
const studentImportSample = [
  "ADM-1001", "Aarav Sharma", "aarav@example.com", "Class 1", "A", "1",
  "male", "2016-05-12", "A+", "Raj Sharma", "Neha Sharma", "Raj Sharma",
  "parent@example.com", "9876543210", "", "", "", "", "", "Raj Sharma",
  "9876543210", "Father", "12 Main Street", "", "India", "Delhi", "New Delhi",
  "Delhi", "New Delhi", "110001", "", "", "Indian", "", "", "", "", "active",
];

export default function StudentList() {
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const isTeacher = user?.role === "teacher";
  const canCreatePortalAccounts = usePermission("students", "create");
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [search, setSearch] = useState("");
  const [classId, setClassId] = useState("");
  const [teacherDefaultClassId, setTeacherDefaultClassId] = useState("");
  const teacherFilterInitialized = useRef(false);
  const [gender, setGender] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [sortField, setSortField] = useState("admissionNo");
  const [sortOrder, setSortOrder] = useState("asc");
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState("");
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [summaryRefresh, setSummaryRefresh] = useState(0);
  const [photoUrls, setPhotoUrls] = useState({});
  const [importOpen, setImportOpen] = useState(false);
  const [portalAccountsLoading, setPortalAccountsLoading] = useState(false);
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [portalResult, setPortalResult] = useState(null);

  useEffect(() => {
    if (isTeacher) return undefined;
    let active = true;
    API.get("/classes", { params: { limit: 100 } })
      .then((response) => {
        if (active) setClasses(response.data.data || []);
      })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Failed to load classes");
      });
    return () => {
      active = false;
    };
  }, [isTeacher]);

  useEffect(() => {
    let active = true;
    API.get("/students", { params: { page: 1, limit: 1 } })
      .then((response) => {
        if (active) {
          setSummary({
            total: response.data.total,
            activeCount: response.data.activeCount,
          });
          setSummaryError("");
        }
      })
      .catch((error) => {
        if (active) setSummaryError(error.response?.data?.message || "Failed to load student totals");
      })
      .finally(() => {
        if (active) setSummaryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [summaryRefresh]);

  useEffect(() => {
    let active = true;
    API.get("/students", {
      params: {
        page,
        limit: 10,
        search,
        sortField,
        sortOrder,
        ...(classId && { classId }),
        ...(gender && { gender }),
        ...(status && { status }),
      },
    })
      .then((response) => {
        if (!active) return;
        setStudents(response.data.data || []);
        if (isTeacher && response.data.teacherScope) {
          const teacherScope = response.data.teacherScope;
          setClasses(teacherScope.classes || []);
          setTeacherDefaultClassId(teacherScope.defaultClassId || "");
          if (!teacherFilterInitialized.current) {
            teacherFilterInitialized.current = true;
            if (teacherScope.defaultClassId) setClassId(String(teacherScope.defaultClassId));
          }
        }
        setTotal(response.data.total || 0);
        setPageError("");
      })
      .catch((error) => {
        if (active) {
          const message = error.response?.data?.message || "Failed to load students";
          setPageError(message);
          notify.error(message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, search, classId, gender, status, sortField, sortOrder, refresh, isTeacher]);

  useEffect(() => {
    let active = true;
    const createdUrls = [];
    const studentsWithPhotos = students.filter((student) => student.photo);
    Promise.all(
      studentsWithPhotos.map(async (student) => {
        try {
          const response = await API.get(`/students/${student._id}/files/photo`, { responseType: "blob" });
          const url = URL.createObjectURL(response.data);
          createdUrls.push(url);
          return [student._id, url];
        } catch {
          return [student._id, null];
        }
      }),
    ).then((entries) => {
      if (active) setPhotoUrls(Object.fromEntries(entries));
    });
    return () => {
      active = false;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [students]);

  const resetFilters = () => {
    setSearch("");
    setClassId("");
    setSelectedStudents([]);
    setGender("");
    setStatus("");
    setPage(1);
    setPageError("");
    setLoading(true);
    setRefresh((current) => current + 1);
  };

  const handleDelete = async (student) => {
    try {
      await notify.promise(
        API.delete(`/students/${student._id}`),
        {
          loading: "Deleting student...",
          success: "Student deleted",
          error: (requestError) => requestError.response?.data?.message || "Failed to delete student",
        },
      );
      setSummaryRefresh((current) => current + 1);
      if (students.length === 1 && page > 1) {
        setLoading(true);
        setPage((current) => current - 1);
      } else {
        setLoading(true);
        setRefresh((current) => current + 1);
      }
    } catch (error) {
      setLoading(false);
      notify.error(error.response?.data?.message || "Failed to delete student");
    }
  };

  const handleStatusChange = async (student) => {
    const nextStatus = student.status === "inactive" ? "active" : "inactive";
    try {
      await notify.promise(
        API.patch(`/students/${student._id}/status`, { status: nextStatus }),
        {
          loading: "Updating student status...",
          success: `Student marked ${nextStatus}`,
          error: (requestError) => requestError.response?.data?.message || "Failed to update student status",
        },
      );
      setLoading(true);
      setRefresh((current) => current + 1);
      setSummaryRefresh((current) => current + 1);
    } catch (error) {
      notify.error(error.response?.data?.message || "Failed to update student status");
    }
  };

  const handleCreatePortalAccounts = async () => {
    if (!classId) {
      notify.warning("Select a class before creating portal accounts");
      return;
    }
    setPortalAccountsLoading(true);
    try {
      const response = await notify.promise(
        API.post("/students/portal-accounts", {
          classId,
          ...(selectedStudents.length && {
            studentIds: selectedStudents.map((student) => student._id),
          }),
        }),
        {
          loading: "Creating parent portal accounts...",
          success: "Portal account setup complete",
          error: (requestError) => requestError.response?.data?.message || "Unable to create portal accounts",
        },
      );
      setPortalResult(response.data.data);
      setSelectedStudents([]);
    } catch {
      // The promise toast displays the API error.
    } finally {
      setPortalAccountsLoading(false);
    }
  };

  const handleResetPortalPassword = async (student, accountType) => {
    try {
      const response = await notify.promise(
        API.post(`/students/${student._id}/portal/reset-password`, { accountType }),
        {
          loading: `Resetting ${accountType} portal password...`,
          success: (response) => response.data.message,
          error: (requestError) => requestError.response?.data?.message || "Unable to reset portal password",
        },
      );
      const resetData = response.data.data || {};
      setPortalResult({
        created: 0,
        alreadyExisted: resetData.accountsReset || 0,
        skipped: [],
        failed: [],
        emailWarnings: resetData.emailWarnings || [],
        credentials: resetData.credentials || [],
        results: (resetData.credentials || []).map((credential) => ({
          student: credential.student,
          studentId: student._id,
          loginId: credential.loginId,
          status: "Reset",
          reason: `${credential.accountType} password reset; password change is required at next login`,
        })),
      });
    } catch {
      // The promise toast displays the API error.
    }
  };

  const retryStudents = () => {
    setPageError("");
    setLoading(true);
    setRefresh((current) => current + 1);
  };

  const retrySummary = () => {
    setSummaryLoading(true);
    setSummaryError("");
    setSummaryRefresh((current) => current + 1);
  };

  const columns = [
    {
      field: "userId.name",
      header: "Student",
      sortable: false,
      body: (student) => (
        <PersonCell
          name={student.userId?.name}
          subtext={student.userId?.email}
          image={photoUrls[student._id]}
        />
      ),
      className: "min-w-60",
      headerClassName: "min-w-60",
    },
    { field: "admissionNo", header: "Admission No.", body: (student) => student.admissionNo || "—" },
    {
      field: "classId.className",
      header: "Class",
      sortable: false,
      body: (student) => student.classId ? `${student.classId.className} - ${student.classId.section}` : "—",
    },
    { field: "rollNumber", header: "Roll No.", body: (student) => student.rollNumber || "—" },
    {
      field: "fatherName",
      header: "Parent / Contact",
      sortable: false,
      body: (student) => (
        <PersonCell
          name={student.fatherName || student.parentName || "—"}
          subtext={student.contactNumber || ""}
          className="gap-2"
        />
      ),
      className: "min-w-56",
      headerClassName: "min-w-56",
    },
    {
      field: "status",
      header: "Status",
      body: (student) => <StatusBadge status={student.status || "active"} />,
      className: "min-w-36",
      headerClassName: "min-w-36",
    },
  ];

  const rowActions = {
    view: (student) => navigate(`/students/${student._id}`),
    edit: (student) => navigate(`/students/${student._id}/edit`),
    delete: handleDelete,
    getLabel: (student) => student.userId?.name || "student",
    moreActions: (student) => [
      {
        label: "Reset student portal password",
        onSelect: () => handleResetPortalPassword(student, "student"),
      },
      ...(student.parentEmail ? [{
        label: "Reset parent portal password",
        onSelect: () => handleResetPortalPassword(student, "parent"),
      }] : []),
      {
        label: student.status === "inactive" ? "Activate" : "Deactivate",
        onSelect: () => handleStatusChange(student),
      },
    ],
  };

  const filterSlot = (
    <>
      <div className="w-full min-w-[150px] sm:w-[150px] sm:flex-none">
        <Select
          className="premium-filter-control"
          name="class-filter"
          aria-label="Filter by class"
          value={classId}
          onChange={(event) => { setClassId(event.target.value); setSelectedStudents([]); setPage(1); setPageError(""); setLoading(true); }}
        >
          <option value="">All classes</option>
          {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} - {schoolClass.section}</option>)}
        </Select>
      </div>
      <div className="w-full min-w-[150px] sm:w-[150px] sm:flex-none">
        <Select
          className="premium-filter-control"
          name="gender-filter"
          aria-label="Filter by gender"
          value={gender}
          onChange={(event) => { setGender(event.target.value); setPage(1); setPageError(""); setLoading(true); }}
        >
          <option value="">All genders</option>
          <option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
        </Select>
      </div>
      <div className="w-full min-w-[150px] sm:w-[150px] sm:flex-none">
        <Select
          className="premium-filter-control"
          name="status-filter"
          aria-label="Filter by status"
          value={status}
          onChange={(event) => { setStatus(event.target.value); setPage(1); setPageError(""); setLoading(true); }}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option><option value="inactive">Inactive</option>
        </Select>
      </div>
      <SecondaryButton className="premium-toolbar-control" onClick={resetFilters}>Reset</SecondaryButton>
    </>
  );
  const teacherDefaultClass = classes.find(
    (schoolClass) => String(schoolClass._id) === String(classId),
  );

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Students"
        subtitle="Manage student records, enrollment, and status."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Students"]}
      />
      {isTeacher && classId && classId === teacherDefaultClassId && (
        <div className="flex">
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-full border border-primary-200 bg-primary-50 px-3 py-1.5 text-sm font-medium text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-primary-800 dark:bg-primary-950 dark:text-primary-200"
            aria-label={`Remove My class filter: ${teacherDefaultClass?.className || ""}`}
            onClick={() => { setClassId(""); setPage(1); }}
          >
            My class: {teacherDefaultClass?.className || "Class"}
            {teacherDefaultClass?.section ? `-${teacherDefaultClass.section}` : ""}
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Total students" value={summary?.total ?? "—"} loading={summaryLoading} icon={<FaUsers />} />
        <StatCard label="Active students" value={summary?.activeCount ?? "—"} loading={summaryLoading} icon={<FaUsers />} />
        {summaryError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/20 bg-danger/10 p-4 text-sm text-danger sm:col-span-2">
            <span>{summaryError}</span>
            <SecondaryButton onClick={retrySummary}>Retry totals</SecondaryButton>
          </div>
        )}
      </div>

      <PremiumDataTable
        columns={columns}
        data={students}
        loading={loading}
        error={pageError}
        onRetry={retryStudents}
        title="Student directory"
        subtitle="Search and manage student records."
        searchPlaceholder="Search students"
        searchValue={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(1);
          setPageError("");
          setLoading(true);
        }}
        filters={filterSlot}
        toolbarActions={(
          <Can module="students" action="create">
            <SecondaryButton
              className="premium-toolbar-control"
              onClick={handleCreatePortalAccounts}
              disabled={!classId || portalAccountsLoading}
              icon={<FaKey aria-hidden="true" />}
            >
              {selectedStudents.length
                ? `Create portal accounts (${selectedStudents.length} selected)`
                : "Create portal accounts"}
            </SecondaryButton>
            <Can module="students" action="edit">
              <SecondaryButton className="premium-toolbar-control" onClick={() => setImportOpen(true)} icon={<FaFileImport aria-hidden="true" />}>
                Import
              </SecondaryButton>
            </Can>
          </Can>
        )}
        permissionModule="students"
        selectableRows={canCreatePortalAccounts}
        selection={selectedStudents}
        onSelectionChange={(event) => {
          const visibleIds = new Set(students.map((student) => student._id));
          setSelectedStudents((current) => [
            ...current.filter((student) => !visibleIds.has(student._id)),
            ...event.value,
          ]);
        }}
        onAdd={() => navigate("/students/add-student")}
        addLabel="Add Student"
        rowActions={rowActions}
        emptyTitle="No students found"
        emptyMessage="Try changing your filters or add a new student."
        rows={10}
        rowsPerPageOptions={[10]}
        totalRecords={total}
        first={(page - 1) * 10}
        lazy
        sortField={sortField}
        sortOrder={sortOrder === "asc" ? 1 : -1}
        onSort={(event) => {
          setSortField(event.sortField);
          setSortOrder(event.sortOrder === 1 ? "asc" : "desc");
          setPage(1);
          setPageError("");
          setLoading(true);
        }}
        onPage={(event) => {
          const nextPage = Math.floor(event.first / event.rows) + 1;
          if (nextPage !== page) {
            setLoading(true);
            setPage(nextPage);
          }
        }}
        globalFilterFields={[
          "userId.name",
          "userId.email",
          "admissionNo",
          "classId.className",
          "fatherName",
          "parentName",
          "contactNumber",
        ]}
      />

      {importOpen && (
        <DataImportModal
          title="Students"
          endpoint="/students/import"
          columns={studentImportColumns}
          requiredColumns={studentImportRequiredColumns}
          sampleRow={studentImportSample}
          onComplete={() => {
            setLoading(true);
            setRefresh((current) => current + 1);
            setSummaryRefresh((current) => current + 1);
          }}
          onClose={() => setImportOpen(false)}
        />
      )}
      <PortalAccountsResultDialog
        visible={Boolean(portalResult)}
        result={portalResult}
        onHide={() => setPortalResult(null)}
      />
    </section>
  );
}
