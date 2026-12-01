import { useEffect, useState } from "react";
import API from "../services/api";
import DashboardLayout from "../layouts/DashboardLayout";
import { FaPlus } from "react-icons/fa";
import { FiEdit2, FiTrash2 } from "react-icons/fi";
import TeacherModal from "../components/TeacherModal";
import PageHeader from "../components/UI/PageHeader";
import PrimaryButton from "../components/UI/PrimaryButton";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import IconButton from "../components/UI/IconButton";
import { notify } from "../utils/toast.jsx";

export default function TeacherPage() {
  const [teachers, setTeachers] = useState([]);

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  const [sortField, setSortField] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState("desc");

  const [modalOpen, setModalOpen] = useState(false);
  const [editData, setEditData] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  // 🔄 Fetch Teachers
  const fetchTeachers = async () => {
    try {
      const res = await API.get(
        `/teachers?page=${page}&limit=6&search=${search}&sortField=${sortField}&sortOrder=${sortOrder}`,
      );

      setTeachers(res.data.data);
      setTotalPages(res.data.totalPages);
      setTotalRecords(res.data.total);
    } catch {
      notify.error("Failed to fetch teachers");
    }
  };

  useEffect(() => {
    fetchTeachers();
  }, [page, search, sortField, sortOrder]);

  // 🔀 Sorting
  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortOrder("asc");
    }
  };

  // ➕ Add / Update
  const handleSubmit = async (form) => {
    try {
      if (editData) {
        await notify.promise(
          API.put(`/teachers/${editData._id}`, form),
          {
            loading: "Saving teacher...",
            success: "Teacher updated",
            error: (requestError) => requestError.response?.data?.message || "Unable to save teacher",
          },
        );
      } else {
        await notify.promise(
          API.post("/teachers", form),
          {
            loading: "Saving teacher...",
            success: "Teacher added",
            error: (requestError) => requestError.response?.data?.message || "Unable to save teacher",
          },
        );
      }

      setModalOpen(false);
      setEditData(null);
      fetchTeachers();
      return true;
    } catch (err) {
      notify.error(err.response?.data?.message || "Unable to save teacher");
      return false;
    }
  };

  // ✏️ Edit
  const handleEdit = (item) => {
    setEditData(item);
    setModalOpen(true);
  };

  // ❌ Delete
  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await notify.promise(
        API.delete(`/teachers/${deleteTarget._id}`),
        {
          loading: "Deleting teacher...",
          success: "Teacher deleted",
          error: (requestError) => requestError.response?.data?.message || "Unable to delete teacher",
        },
      );
      setDeleteTarget(null);
      await fetchTeachers();
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to delete teacher");
    }
  };

  return (
    <>
      <PageHeader
        className="mb-6"
        title="Teachers"
        subtitle="Manage teacher profiles and employment details."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Teachers"]}
        actions={
          <PrimaryButton
            onClick={() => {
              setEditData(null);
              setModalOpen(true);
            }}
          >
            <FaPlus /> Add Teacher
          </PrimaryButton>
        }
      />

      {/* SEARCH */}
      <div className="bg-white p-4 rounded shadow mb-6">
        <input
          placeholder="Search teacher..."
          className="border px-4 py-2 rounded w-80"
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
      </div>

      {/* TABLE */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-100 text-gray-600">
            <tr>
              <th className="px-6 py-3 text-left">#</th>

              <th
                onClick={() => handleSort("name")}
                className="px-6 py-3 text-left cursor-pointer"
              >
                Name {sortField === "name" && (sortOrder === "asc" ? "↑" : "↓")}
              </th>

              <th
                onClick={() => handleSort("email")}
                className="px-6 py-3 text-left cursor-pointer"
              >
                Email{" "}
                {sortField === "email" && (sortOrder === "asc" ? "↑" : "↓")}
              </th>

              <th className="px-6 py-3 text-center">Actions</th>
            </tr>
          </thead>

          <tbody>
            {teachers.map((t, i) => (
              <tr key={t._id} className="border-b hover:bg-gray-50">
                <td className="px-6 py-3 text-left">
                  {(page - 1) * 6 + i + 1}
                </td>

                <td className="px-6 py-3 text-left font-medium">{t.name}</td>

                <td className="px-6 py-3 text-left">{t.email}</td>

                <td className="px-6 py-3 text-center">
                  <div className="flex justify-center gap-2">
                    <IconButton
                      icon={<FiEdit2 aria-hidden="true" />}
                      aria-label={`Edit ${t.name || "teacher"}`}
                      variant="primary"
                      size="sm"
                      onClick={() => handleEdit(t)}
                    />

                    <IconButton
                      icon={<FiTrash2 aria-hidden="true" />}
                      variant="danger"
                      size="sm"
                      onClick={() => setDeleteTarget(t)}
                      aria-label={`Delete ${t.name || "teacher"}`}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* PAGINATION */}
        <div className="flex justify-between items-center px-6 py-4 border-t">
          <span className="text-sm text-gray-500">
            Showing {(page - 1) * 6 + 1} to {(page - 1) * 6 + teachers.length}{" "}
            of {totalRecords}
          </span>

          <div className="flex gap-2">
            <button
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
              className="px-3 py-1 border rounded"
            >
              Prev
            </button>

            {[...Array(totalPages)].map((_, i) => (
              <button
                key={i}
                onClick={() => setPage(i + 1)}
                className={`px-3 py-1 rounded ${
                  page === i + 1 ? "bg-indigo-600 text-white" : "border"
                }`}
              >
                {i + 1}
              </button>
            ))}

            <button
              disabled={page === totalPages}
              onClick={() => setPage(page + 1)}
              className="px-3 py-1 border rounded"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* MODAL */}
      <TeacherModal
        key={`${modalOpen}-${editData?._id || "new"}`}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        editData={editData}
      />
      <ConfirmPopup
        visible={Boolean(deleteTarget)}
        onHide={() => setDeleteTarget(null)}
        header="Delete teacher?"
        message={`This will permanently delete ${deleteTarget?.name || "this teacher"}.`}
        acceptLabel="Delete"
        accept={handleDelete}
      />
    </>
  );
}
