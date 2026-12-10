import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FaChalkboardTeacher, FaFileImport } from "react-icons/fa";
import API from "../../services/api";
import TeacherFormModal from "../../components/TeacherFormModal";
import DataImportModal from "../../components/DataImportModal";
import ConfirmPopup from "../../components/UI/ConfirmPopup";
import PageHeader from "../../components/UI/PageHeader";
import PremiumDataTable from "../../components/UI/PremiumDataTable";
import SecondaryButton from "../../components/UI/SecondaryButton";
import Select from "../../components/UI/Select";
import StatCard from "../../components/UI/StatCard";
import { notify } from "../../utils/toast.jsx";
import { DateCell, PersonCell, StatusBadge } from "../../components/UI/tableTemplates";
import Can from "../../components/Can";

const PAGE_SIZE = 10;

const teacherImportColumns = [
  "teacherProfile.employeeId", "name", "email", "teacherProfile.phone",
  "teacherProfile.gender", "teacherProfile.dateOfBirth",
  "teacherProfile.designation", "teacherProfile.department",
  "teacherProfile.qualification", "teacherProfile.specialization",
  "teacherProfile.joiningDate", "teacherProfile.employmentType",
  "teacherProfile.address", "teacherProfile.emergencyContactName",
  "teacherProfile.emergencyContactPhone", "status",
];
const teacherImportRequiredColumns = teacherImportColumns.filter((column) => column !== "status");
const teacherImportSample = [
  "EMP-1001", "Priya Patel", "priya@example.com", "9876543210", "female",
  "1990-04-15", "Teacher", "Mathematics", "B.Ed", "Mathematics",
  "2020-06-01", "full_time", "12 Main Street, Delhi", "Amit Patel",
  "9876543211", "active",
];

export default function TeacherList() {
  const navigate = useNavigate();
  const [teachers, setTeachers] = useState([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [sortField, setSortField] = useState("name");
  const [sortOrder, setSortOrder] = useState("asc");
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState("");
  const [summaryRefresh, setSummaryRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editTeacher, setEditTeacher] = useState(null);
  const [photoUrls, setPhotoUrls] = useState({});
  const [importOpen, setImportOpen] = useState(false);
  const [credentialsTeacher, setCredentialsTeacher] = useState(null);
  const [employmentConflict, setEmploymentConflict] = useState(null);

  useEffect(() => {
    let active = true;
    API.get("/teachers", { params: { page: 1, limit: 1 } })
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
        if (active) setSummaryError(error.response?.data?.message || "Failed to load teacher totals");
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
    API.get("/teachers", {
      params: {
        page,
        limit: PAGE_SIZE,
        search,
        sortField,
        sortOrder,
        ...(status && { status }),
      },
    })
      .then((response) => {
        if (!active) return;
        setTeachers(response.data.data || []);
        setTotal(response.data.total || 0);
        setPageError("");
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.message || "Failed to load teachers";
        setPageError(message);
        notify.error(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, search, status, sortField, sortOrder]);

  useEffect(() => {
    let active = true;
    const createdUrls = [];
    const teachersWithPhotos = teachers.filter((teacher) => teacher.teacherProfile?.photo?.mimeType);
    Promise.all(
      teachersWithPhotos.map(async (teacher) => {
        try {
          const response = await API.get(`/teachers/${teacher._id}/photo`, { responseType: "blob" });
          const url = URL.createObjectURL(response.data);
          createdUrls.push(url);
          return [teacher._id, url];
        } catch (error) {
          if (active && error.response?.status !== 404) {
            notify.error(error.response?.data?.message || `Unable to load ${teacher.name}'s photo`);
          }
          return [teacher._id, null];
        }
      }),
    ).then((entries) => {
      if (active) setPhotoUrls(Object.fromEntries(entries));
    });
    return () => {
      active = false;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [teachers]);

  const refreshList = async () => {
    setLoading(true);
    setPageError("");
    try {
      const response = await API.get("/teachers", {
        params: {
          page,
          limit: PAGE_SIZE,
          search,
          sortField,
          sortOrder,
          ...(status && { status }),
        },
      });
      setTeachers(response.data.data || []);
      setTotal(response.data.total || 0);
    } catch (error) {
      const message = error.response?.data?.message || "Failed to refresh teachers";
      setPageError(message);
      notify.error(message);
    } finally {
      setLoading(false);
      setSummaryRefresh((current) => current + 1);
    }
  };

  const retrySummary = () => {
    setSummaryLoading(true);
    setSummaryError("");
    setSummaryRefresh((current) => current + 1);
  };

  const saveTeacher = async (form, photoFile) => {
    try {
      const teacherData = new FormData();
      teacherData.append("teacherData", JSON.stringify(form));
      if (photoFile) teacherData.append("photo", photoFile);
      await notify.promise(
        editTeacher
          ? API.put(`/teachers/${editTeacher._id}`, teacherData)
          : API.post("/teachers", teacherData),
        {
          loading: "Saving teacher...",
          success: (result) => !editTeacher && result.data.loginEnabled === false
            ? "Teacher profile added without a login account"
            : !editTeacher && result.data.credentialsSent === false
            ? { type: "error", message: result.data.message }
            : editTeacher ? "Teacher profile updated" : "Teacher added and credentials emailed",
          error: (requestError) => requestError.response?.data?.message || "Unable to save teacher",
        },
      );
      setModalOpen(false);
      setEditTeacher(null);
      setEmploymentConflict(null);
      await refreshList();
      return true;
    } catch (error) {
      if (error.response?.data?.code === "EMPLOYMENT_DATE_CONFLICT") {
        setEmploymentConflict(error.response.data);
      }
      notify.error(error.response?.data?.message || "Unable to save teacher");
      return false;
    }
  };

  const toggleStatus = async (teacher) => {
    const nextStatus = teacher.status === "inactive" ? "active" : "inactive";
    try {
      await notify.promise(
        API.patch(`/teachers/${teacher._id}/status`, { status: nextStatus }),
        {
          loading: "Updating teacher status...",
          success: `Teacher marked ${nextStatus}`,
          error: (requestError) => requestError.response?.data?.message || "Unable to update teacher status",
        },
      );
      await refreshList();
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to update teacher status");
    }
  };

  const sendCredentials = async (teacher) => {
    try {
      await notify.promise(
        API.post(`/teachers/${teacher._id}/send-credentials`),
        {
          loading: "Sending teacher credentials...",
          success: (result) => result.data.message,
          error: (requestError) => requestError.response?.data?.message || "Unable to send teacher credentials",
        },
      );
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to send teacher credentials");
    }
  };

  const deleteTeacher = async (teacher) => {
    try {
      await notify.promise(
        API.delete(`/teachers/${teacher._id}`),
        {
          loading: "Deleting teacher...",
          success: "Teacher deleted",
          error: (requestError) => requestError.response?.data?.message || "Unable to delete teacher",
        },
      );
      if (teachers.length === 1 && page > 1) {
        setLoading(true);
        setPage((current) => current - 1);
      } else {
        await refreshList();
      }
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to delete teacher");
    }
  };

  const columns = [
    {
      field: "name",
      header: "Teacher",
      body: (teacher) => (
        <PersonCell
          name={teacher.name}
          subtext={teacher.email}
          image={photoUrls[teacher._id]}
        />
      ),
      className: "min-w-64",
      headerClassName: "min-w-64",
    },
    {
      field: "teacherProfile.employeeId",
      header: "Employee ID",
      body: (teacher) => teacher.teacherProfile?.employeeId || "—",
      className: "min-w-36",
      headerClassName: "min-w-36",
    },
    {
      field: "teacherProfile.department",
      header: "Department",
      body: (teacher) => (
        <PersonCell
          name={teacher.teacherProfile?.department || "—"}
          subtext={[
            teacher.teacherProfile?.designation,
            teacher.teacherProfile?.specialization,
          ].filter(Boolean).join(" · ")}
          className="gap-2"
        />
      ),
      className: "min-w-56",
      headerClassName: "min-w-56",
    },
    {
      field: "teacherProfile.qualification",
      header: "Qualification",
      body: (teacher) => teacher.teacherProfile?.qualification || "—",
      className: "min-w-44",
      headerClassName: "min-w-44",
    },
    {
      field: "teacherProfile.joiningDate",
      header: "Joined",
      body: (teacher) => <DateCell value={teacher.teacherProfile?.joiningDate} />,
      className: "min-w-40",
      headerClassName: "min-w-40",
    },
    {
      field: "status",
      header: "Status",
      body: (teacher) => <StatusBadge status={teacher.status || "active"} />,
      className: "min-w-32",
      headerClassName: "min-w-32",
    },
  ];

  const rowActions = {
    view: (teacher) => navigate(`/teachers/${teacher._id}`),
    edit: (teacher) => {
      setEmploymentConflict(null);
      setEditTeacher(teacher);
      setModalOpen(true);
    },
    delete: deleteTeacher,
    getLabel: (teacher) => teacher.name || "teacher",
    moreActions: (teacher) => [
      {
        label: teacher.status === "inactive" ? "Activate" : "Deactivate",
        onSelect: () => toggleStatus(teacher),
      },
      {
        label: "Email login credentials",
        onSelect: () => setCredentialsTeacher(teacher),
        disabled: teacher.status === "inactive",
      },
    ],
  };

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Teachers"
        subtitle="Manage teacher profiles, employment details, and account status."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Teachers"]}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Total teachers" value={summary?.total ?? "—"} loading={summaryLoading} icon={<FaChalkboardTeacher />} />
        <StatCard label="Active teachers" value={summary?.activeCount ?? "—"} loading={summaryLoading} icon={<FaChalkboardTeacher />} />
        {summaryError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/20 bg-danger/10 p-4 text-sm text-danger sm:col-span-2">
            <span>{summaryError}</span>
            <SecondaryButton onClick={retrySummary}>Retry totals</SecondaryButton>
          </div>
        )}
      </div>

      <PremiumDataTable
        columns={columns}
        data={teachers}
        loading={loading}
        error={pageError}
        onRetry={refreshList}
        title="Teacher directory"
        subtitle="Search and manage staff profiles."
        searchPlaceholder="Search name, email, employee ID, subject..."
        searchValue={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(1);
          setPageError("");
          setLoading(true);
        }}
        filters={(
          <>
            <div className="w-full sm:w-40">
              <Select
                name="teacher-status"
                aria-label="Filter by account status"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                  setPageError("");
                  setLoading(true);
                }}
              >
                <option value="">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </div>
            {(search || status) && (
              <SecondaryButton
                onClick={() => {
                  setSearch("");
                  setStatus("");
                  setPage(1);
                  setPageError("");
                  setLoading(true);
                }}
              >
                Reset
              </SecondaryButton>
            )}
          </>
        )}
        toolbarActions={(
          <Can module="teachers" action="create">
            <Can module="teachers" action="edit">
              <SecondaryButton onClick={() => setImportOpen(true)} icon={<FaFileImport aria-hidden="true" />}>
                Import
              </SecondaryButton>
            </Can>
          </Can>
        )}
        permissionModule="teachers"
        onAdd={() => {
          setEmploymentConflict(null);
          setEditTeacher(null);
          setModalOpen(true);
        }}
        addLabel="Add teacher"
        rowActions={rowActions}
        emptyTitle="No teachers found"
        emptyMessage="Add a teacher profile to get started."
        rows={PAGE_SIZE}
        rowsPerPageOptions={[PAGE_SIZE]}
        totalRecords={total}
        first={(page - 1) * PAGE_SIZE}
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
            setPage(nextPage);
            setPageError("");
            setLoading(true);
          }
        }}
        globalFilterFields={[
          "name",
          "email",
          "teacherProfile.employeeId",
          "teacherProfile.department",
          "teacherProfile.designation",
          "teacherProfile.specialization",
          "teacherProfile.qualification",
        ]}
      />

      {modalOpen && (
        <TeacherFormModal
          key={editTeacher?._id || "new"}
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onSubmit={saveTeacher}
          teacher={editTeacher}
          employmentConflict={employmentConflict}
        />
      )}
      {importOpen && (
        <DataImportModal
          title="Teachers"
          endpoint="/teachers/import"
          columns={teacherImportColumns}
          requiredColumns={teacherImportRequiredColumns}
          sampleRow={teacherImportSample}
          onComplete={() => {
            setLoading(true);
            refreshList();
          }}
          onClose={() => setImportOpen(false)}
        />
      )}
      <ConfirmPopup
        visible={Boolean(credentialsTeacher)}
        onHide={() => setCredentialsTeacher(null)}
        header="Send new login credentials?"
        message={credentialsTeacher ? `This resets the password and emails new credentials to ${credentialsTeacher.name} at ${credentialsTeacher.email}.` : ""}
        acceptLabel="Send credentials"
        accept={() => {
          const teacher = credentialsTeacher;
          setCredentialsTeacher(null);
          if (teacher) void sendCredentials(teacher);
        }}
      />
    </section>
  );
}
