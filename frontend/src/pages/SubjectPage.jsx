import { useEffect, useState } from "react";
import { FaBookOpen } from "react-icons/fa";
import API from "../services/api";
import { DateCell, PersonCell, StatusBadge } from "../components/UI/tableTemplates";
import PageHeader from "../components/UI/PageHeader";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import SecondaryButton from "../components/UI/SecondaryButton";
import StatCard from "../components/UI/StatCard";
import { notify } from "../utils/toast.jsx";
import SubjectModal from "../components/SubjectModal";

const PAGE_SIZE = 6;

export default function SubjectPage() {
  const [subjects, setSubjects] = useState([]);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [sortField, setSortField] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState("desc");
  const [modalOpen, setModalOpen] = useState(false);
  const [editData, setEditData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;

    API.get(
      `/subjects?page=${page}&limit=${PAGE_SIZE}&search=${search}&sortField=${sortField}&sortOrder=${sortOrder}`,
    )
      .then((response) => {
        if (!active) return;
        setSubjects(response.data.data || []);
        setTotalRecords(response.data.total || 0);
        setPageError("");
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.message || "Failed to fetch subjects";
        setPageError(message);
        notify.error(message, "Unable to load subjects");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, search, sortField, sortOrder, refresh]);

  const openAddDialog = () => {
    setEditData(null);
    setModalOpen(true);
  };

  const handleSubmit = async (form) => {
    setSaving(true);
    try {
      if (editData) {
        await notify.promise(
          API.put(`/subjects/${editData._id}`, form),
          {
            loading: "Saving subject...",
            success: "Subject updated successfully",
            error: (requestError) => requestError.response?.data?.message || "Unable to save subject",
          },
        );
      } else {
        await notify.promise(
          API.post("/subjects", form),
          {
            loading: "Saving subject...",
            success: "Subject added successfully",
            error: (requestError) => requestError.response?.data?.message || "Unable to save subject",
          },
        );
      }

      setModalOpen(false);
      setEditData(null);
      setPageError("");
      setLoading(true);
      setRefresh((current) => current + 1);
      return true;
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to save subject");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (subject) => {
    setEditData(subject);
    setModalOpen(true);
  };

  const handleDelete = async (subject) => {
    try {
      await notify.promise(
        API.delete(`/subjects/${subject._id}`),
        {
          loading: "Deleting subject...",
          success: "Subject deleted successfully",
          error: (requestError) => requestError.response?.data?.message || "Unable to delete subject",
        },
      );
      setLoading(true);
      setPageError("");

      if (subjects.length === 1 && page > 1) {
        setPage((current) => current - 1);
      } else {
        setRefresh((current) => current + 1);
      }
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to delete subject");
    }
  };

  const retrySubjects = () => {
    setPageError("");
    setLoading(true);
    setRefresh((current) => current + 1);
  };

  const columns = [
    {
      field: "name",
      header: "Subject",
      body: (subject) => <PersonCell name={subject.name} />,
      style: { minWidth: "16rem" },
    },
    {
      field: "createdAt",
      header: "Created",
      body: (subject) => <DateCell value={subject.createdAt} />,
      style: { minWidth: "10rem" },
    },
    {
      field: "classes",
      header: "Used in classes",
      sortable: false,
      body: (subject) => subject.classes?.length
        ? <div className="flex flex-wrap gap-1.5">{subject.classes.map((name) => <StatusBadge key={name} status={name} />)}</div>
        : <span className="text-muted">Not assigned</span>,
      style: { minWidth: "15rem" },
    },
  ];

  return (
    <section className="min-h-full space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Subjects"
        subtitle="Manage the subject directory for your school."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Subjects"]}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Total subjects" value={totalRecords} icon={<FaBookOpen />} />
        <StatCard label="Subjects on this page" value={subjects.length} icon={<FaBookOpen />} />
      </div>

      <PremiumDataTable
        permissionModule="subjects"
        columns={columns}
        data={subjects}
        loading={loading}
        error={pageError}
        onRetry={retrySubjects}
        title="Subject directory"
        subtitle="Search and manage school subjects."
        searchPlaceholder="Search subjects..."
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
        onAdd={openAddDialog}
        addLabel="Add Subject"
        rowActions={{
          edit: handleEdit,
          delete: handleDelete,
          getLabel: (subject) => subject.name || "subject",
        }}
        emptyTitle="No subjects found"
        emptyMessage="Add a subject to start building your school’s academic directory."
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
        globalFilterFields={["name"]}
      />

      <SubjectModal
        key={`${modalOpen ? "open" : "closed"}-${editData?._id || "new"}`}
        visible={modalOpen}
        onHide={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        editData={editData}
        saving={saving}
      />
    </section>
  );
}
