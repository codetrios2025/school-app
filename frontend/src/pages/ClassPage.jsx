import { useEffect, useState } from "react";
import { FaUsers } from "react-icons/fa";
import { FiBookOpen } from "react-icons/fi";
import API from "../services/api";
import ClassModal from "../components/ClassModal";
import ClassSubjectsDialog from "../components/ClassSubjectsDialog";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import SecondaryButton from "../components/UI/SecondaryButton";
import StatCard from "../components/UI/StatCard";
import StatusBadgePrimitive from "../components/UI/StatusBadge";
import { DateCell, PersonCell } from "../components/UI/tableTemplates";
import { notify } from "../utils/toast.jsx";
import { usePermission } from "../features/auth/permissions";

const PAGE_SIZE = 6;

export default function ClassPage() {
  const canEditClasses = usePermission("classes", "edit");
  const [classes, setClasses] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [subjectsClass, setSubjectsClass] = useState(null);
  const [editData, setEditData] = useState(null);
  const [sortField, setSortField] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState("desc");
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    API.get("/classes", {
      params: { page, limit: PAGE_SIZE, search, sortField, sortOrder },
    })
      .then((response) => {
        if (!active) return;
        setClasses(response.data.data || []);
        setTotalRecords(response.data.total || 0);
        setPageError("");
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.message || "Failed to fetch classes";
        setPageError(message);
        notify.error(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, search, sortField, sortOrder, refresh]);

  useEffect(() => {
    let active = true;
    if (!canEditClasses) return undefined;
    API.get("/teachers", { params: { page: 1, limit: 100, status: "active" } })
      .then((response) => {
        if (active) setTeachers(response.data.data || []);
      })
      .catch((error) => {
        if (active) notify.error(error.response?.data?.message || "Failed to load teachers");
      });
    return () => {
      active = false;
    };
  }, [canEditClasses]);

  const handleSubmit = async (form) => {
    try {
      const { teacherAssignmentError } = await notify.promise(
        (async () => {
          let savedClass;
          let teacherAssignmentError;
          if (editData) {
            const response = await API.put(`/classes/${editData._id}`, {
              className: form.className,
              section: form.section,
            });
            savedClass = response.data.data;
            await API.patch(`/classes/${editData._id}/class-teacher`, {
              teacherId: form.classTeacherId || null,
            });
          } else {
            const response = await API.post("/classes", {
              className: form.className,
              section: form.section,
            });
            savedClass = response.data.data;
            if (savedClass?._id && form.classTeacherId) {
              try {
                await API.patch(`/classes/${savedClass._id}/class-teacher`, {
                  teacherId: form.classTeacherId,
                });
              } catch (error) {
                teacherAssignmentError = error;
              }
            }
          }
          return { savedClass, teacherAssignmentError };
        })(),
        {
          loading: "Saving class...",
          success: (result) => result.teacherAssignmentError
            ? {
                type: "error",
                message: `Class created, but the teacher could not be assigned. ${result.teacherAssignmentError.response?.data?.message || ""}`.trim(),
              }
            : editData ? "Class updated successfully" : "Class added successfully",
          error: (requestError) => requestError.response?.data?.message || requestError.message || "Something went wrong",
        },
      );
      setModalOpen(false);
      setEditData(null);
      setLoading(true);
      setRefresh((current) => current + 1);
      if (teacherAssignmentError) {
        return true;
      }
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || error.message || "Something went wrong");
      return false;
    }
  };

  const handleEdit = (schoolClass) => {
    setEditData(schoolClass);
    setModalOpen(true);
  };

  const handleDelete = async (schoolClass) => {
    try {
      await notify.promise(
        API.delete(`/classes/${schoolClass._id}`),
        {
          loading: "Deleting class...",
          success: "Class deleted",
          error: (requestError) => requestError.response?.data?.message || "Delete failed",
        },
      );
      setLoading(true);
      if (classes.length === 1 && page > 1) setPage((current) => current - 1);
      else setRefresh((current) => current + 1);
    } catch (error) {
      notify.error(error.response?.data?.message || "Delete failed");
    }
  };

  const retryClasses = () => {
    setPageError("");
    setLoading(true);
    setRefresh((current) => current + 1);
  };

  const columns = [
    {
      field: "className",
      header: "Class",
      body: (schoolClass) => (
        <span className="font-medium text-[var(--color-text)]">{schoolClass.className}</span>
      ),
      style: { minWidth: "10rem" },
    },
    {
      field: "section",
      header: "Section",
      body: (schoolClass) => (
        <StatusBadgePrimitive tone="neutral">{schoolClass.section}</StatusBadgePrimitive>
      ),
      style: { minWidth: "8rem" },
    },
    {
      field: "classTeacherId.name",
      header: "Class teacher",
      sortable: false,
      body: (schoolClass) =>
        schoolClass.classTeacherId?.name ? (
          <PersonCell
            name={schoolClass.classTeacherId.name}
            subtext={schoolClass.classTeacherId.teacherProfile?.employeeId}
          />
        ) : (
          <span className="italic text-muted">Not assigned</span>
        ),
      style: { minWidth: "15rem" },
    },
    {
      field: "studentCount",
      header: "Students",
      sortable: false,
      body: (schoolClass) => {
        const count = schoolClass.studentCount ?? schoolClass.studentsCount ??
          (Array.isArray(schoolClass.students) ? schoolClass.students.length : null);
        return count ?? "—";
      },
      style: { width: "7rem" },
    },
    {
      field: "createdAt",
      header: "Created",
      body: (schoolClass) => <DateCell value={schoolClass.createdAt} />,
      style: { minWidth: "10rem" },
    },
  ];

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Classes"
        subtitle="Manage classes, sections, and class teachers."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Classes"]}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Total classes" value={totalRecords} icon={<FaUsers />} />
        <StatCard
          label="Assigned class teachers"
          value={classes.filter((schoolClass) => schoolClass.classTeacherId).length}
          icon={<FaUsers />}
        />
      </div>

      <PremiumDataTable
        permissionModule="classes"
        columns={columns}
        data={classes}
        loading={loading}
        error={pageError}
        onRetry={retryClasses}
        title="Class directory"
        subtitle="Search, sort, and manage class records."
        searchPlaceholder="Search class or section..."
        searchValue={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(1);
          setPageError("");
          setLoading(true);
        }}
        filters={(
          <SecondaryButton
            disabled={!search}
            onClick={() => {
              setSearch("");
              setPage(1);
              setPageError("");
              setLoading(true);
            }}
          >
            Reset
          </SecondaryButton>
        )}
        onAdd={() => {
          setEditData(null);
          setModalOpen(true);
        }}
        addLabel="Add Class"
        rowActions={{
          edit: handleEdit,
          delete: handleDelete,
          moreActions: canEditClasses ? (schoolClass) => [{
            label: "Manage subjects",
            icon: <FiBookOpen aria-hidden="true" />,
            onSelect: () => setSubjectsClass(schoolClass),
          }] : undefined,
          getLabel: (schoolClass) => `${schoolClass.className} ${schoolClass.section}`,
        }}
        emptyTitle="No classes found"
        emptyMessage="Create a class to start organizing students."
        rows={PAGE_SIZE}
        rowsPerPageOptions={[PAGE_SIZE]}
        totalRecords={totalRecords}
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
        globalFilterFields={["className", "section", "classTeacherId.name"]}
      />

      <ClassModal
        key={`${modalOpen}-${editData?._id || "new"}`}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        editData={editData}
        teachers={teachers}
      />
      {subjectsClass && (
        <ClassSubjectsDialog
          key={subjectsClass._id}
          schoolClass={subjectsClass}
          onClose={() => setSubjectsClass(null)}
        />
      )}
    </section>
  );
}
