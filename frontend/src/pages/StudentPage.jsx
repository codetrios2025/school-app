import { useEffect, useState } from "react";
import API from "../services/api";
import DashboardLayout from "../layouts/DashboardLayout";
import { FaPlus } from "react-icons/fa";
import { FiEdit2, FiTrash2 } from "react-icons/fi";
import StudentModal from "../components/StudentModal";
import PageHeader from "../components/UI/PageHeader";
import PrimaryButton from "../components/UI/PrimaryButton";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import IconButton from "../components/UI/IconButton";
import { notify } from "../utils/toast.jsx";

export default function StudentPage() {
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  const [sortField, setSortField] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState("desc");

  const [modalOpen, setModalOpen] = useState(false);
  const [editData, setEditData] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  // 🔄 Fetch Students
  const fetchStudents = async () => {
    const res = await API.get(
      `/students?page=${page}&limit=6&search=${search}&sortField=${sortField}&sortOrder=${sortOrder}`,
    );

    setStudents(res.data.data);
    setTotalPages(res.data.totalPages);
    setTotalRecords(res.data.total);
  };

  // 🔄 Fetch Classes (for dropdown)
  const fetchClasses = async () => {
    const res = await API.get("/classes");
    setClasses(res.data.data);
  };

  useEffect(() => {
    fetchStudents();
    fetchClasses();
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
          API.put(`/students/${editData._id}`, form),
          {
            loading: "Saving student...",
            success: "Student updated successfully",
            error: (requestError) => requestError.response?.data?.message || "Unable to save student",
          },
        );
      } else {
        await notify.promise(
          API.post("/students", form),
          {
            loading: "Saving student...",
            success: "Student added successfully",
            error: (requestError) => requestError.response?.data?.message || "Unable to save student",
          },
        );
      }

      setModalOpen(false);
      setEditData(null);
      fetchStudents().catch((error) => {
        notify.error(error.response?.data?.message || "Student saved, but the list could not be refreshed");
      });
      return true;
    } catch (err) {
      notify.error(err.response?.data?.message || "Unable to save student");
      return false;
    }
  };

  // ✏️ Edit
  const handleEdit = (item) => {
    setEditData({
      ...item,
      classId: item.classId?._id,
    });
    setModalOpen(true);
  };

  // ❌ Delete
  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await notify.promise(
        API.delete(`/students/${deleteTarget._id}`),
        {
          loading: "Deleting student...",
          success: "Student deleted",
          error: (requestError) => requestError.response?.data?.message || "Unable to delete student",
        },
      );
      setDeleteTarget(null);
      await fetchStudents();
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to delete student");
    }
  };

  return (
    <>
      <PageHeader
        className="mb-6"
        title="Students"
        subtitle="Manage student records and enrollment."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Students"]}
        actions={
          <PrimaryButton
            onClick={() => {
              setEditData(null);
              setModalOpen(true);
            }}
          >
            <FaPlus /> Add Student
          </PrimaryButton>
        }
      />

      {/* SEARCH */}
      <div className="bg-white p-4 rounded shadow mb-6">
        <input
          placeholder="Search student..."
          className="border px-4 py-2 rounded w-80"
          value={search}
          onChange={(e) => {
            setPage(1);
            setSearch(e.target.value);
          }}
        />
      </div>

      {/* TABLE */}
      <div className="bg-white rounded shadow overflow-hidden">
        <table className="w-full text-sm">
          {/* HEADER */}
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

              <th className="px-6 py-3 text-left">Roll</th>

              <th className="px-6 py-3 text-left">Class</th>

              <th className="px-6 py-3 text-left">Parent Name</th>
              <th className="px-6 py-3 text-left">Parent Email</th>

              <th className="px-6 py-3 text-left">Contact</th>

              <th className="px-6 py-3 text-center">Actions</th>
            </tr>
          </thead>

          {/* BODY */}
          <tbody>
            {students.map((s, i) => (
              <tr key={s._id} className="border-b hover:bg-gray-50 transition">
                <td className="px-6 py-3 text-left">
                  {(page - 1) * 6 + i + 1}
                </td>

                <td className="px-6 py-3 text-left font-medium">
                  {s.userId?.name}
                </td>

                <td className="px-6 py-3 text-left">{s.userId?.email}</td>

                <td className="px-6 py-3 text-left">{s.rollNumber}</td>

                <td className="px-6 py-3 text-left">
                  {s.classId
                    ? `${s.classId.className} - ${s.classId.section}`
                    : "-"}
                </td>

                <td className="px-6 py-3 text-left">{s.parentName || "-"}</td>

                <td className="px-6 py-3 text-left">{s.parentEmail || "-"}</td>

                <td className="px-6 py-3 text-left">
                  {s.contactNumber || "-"}
                </td>

                {/* ACTIONS FIX */}
                <td className="px-6 py-3 text-center">
                  <div className="flex justify-center items-center gap-2">
                    <IconButton
                      icon={<FiEdit2 aria-hidden="true" />}
                      aria-label={`Edit ${s.userId?.name || "student"}`}
                      variant="primary"
                      size="sm"
                      onClick={() => handleEdit(s)}
                    />

                    <IconButton
                      icon={<FiTrash2 aria-hidden="true" />}
                      variant="danger"
                      size="sm"
                      onClick={() => setDeleteTarget(s)}
                      aria-label={`Delete ${s.userId?.name || "student"}`}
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
            Showing {(page - 1) * 6 + 1} to {(page - 1) * 6 + students.length}{" "}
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
                className={`px-3 py-1 ${
                  page === i + 1 ? "bg-indigo-600 text-white" : "border"
                } rounded`}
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
      <StudentModal
        key={`${modalOpen}-${editData?._id || "new"}`}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        editData={editData}
        classes={classes}
      />
      <ConfirmPopup
        visible={Boolean(deleteTarget)}
        onHide={() => setDeleteTarget(null)}
        header="Delete student?"
        message={`This will permanently delete ${deleteTarget?.userId?.name || "this student"}.`}
        acceptLabel="Delete"
        accept={handleDelete}
      />
    </>
  );
}
