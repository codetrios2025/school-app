import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { FiBell, FiTrash2 } from "react-icons/fi";
import API from "../services/api";
import Card from "../components/UI/Card";
import Button from "../components/UI/Button";
import Input from "../components/UI/Input";
import Select from "../components/UI/Select";
import Badge from "../components/UI/Badge";
import EmptyState from "../components/UI/EmptyState";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import { notify } from "../utils/toast.jsx";
import { Table, TableHead, TableBody, TableRow, TableCell, TableSkeleton } from "../components/UI";
import PageHeader from "../components/UI/PageHeader";
import IconButton from "../components/UI/IconButton";
import Can from "../components/Can";

const initialFilters = { search: "", classId: "", type: "", startDate: "", endDate: "", page: 1 };
const audienceLabel = { all_students: "All students", all_teachers: "All teachers", class: "Class", individual: "Individual" };

export default function NotificationHistory() {
  const user = useSelector((state) => state.auth.user);
  const isAdmin = user?.role === "admin";
  const [data, setData] = useState([]);
  const [classes, setClasses] = useState([]);
  const [filters, setFilters] = useState(initialFilters);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState(null);

  useEffect(() => {
    let active = true;
    const { page, ...filterParams } = filters;
    API.get("/notifications/history", { params: { ...filterParams, page, limit: 10 } })
      .then((response) => { if (active) { setData(response.data.data || []); setTotalPages(response.data.totalPages || 1); } })
      .catch((error) => { if (active) notify.error(error.response?.data?.message || "Unable to load notification history"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters, refreshVersion]);

  useEffect(() => {
    let active = true;
    API.get("/notifications/classes")
      .then((response) => { if (active) setClasses(response.data.data || []); })
      .catch((error) => { if (active) notify.error(error.response?.data?.message || "Unable to load class filters"); });
    return () => { active = false; };
  }, []);

  const updateFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value, page: 1 }));
  const deleteNotification = async () => {
    if (!deleteTarget) return;
    try {
      await notify.promise(
        API.delete(`/notifications/${deleteTarget._id}`),
        {
          loading: "Deleting notification...",
          success: "Notification record deleted",
          error: (requestError) => requestError.response?.data?.message || "Unable to delete notification",
        },
      );
      setData((current) => current.filter((item) => item._id !== deleteTarget._id));
      setDeleteTarget(null);
      setRefreshVersion((current) => current + 1);
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to delete notification");
    }
  };

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Notification history"
        subtitle={isAdmin ? "Review school-wide notification activity." : "Review notifications you have sent."}
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, "Notification history"]}
        actions={<Can module="notifications" action="create"><Link to="/notification"><Button>Compose notification</Button></Link></Can>}
      />

      <Card className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5 sm:p-5">
        <div className="lg:col-span-1"><Input name="notification-search" value={filters.search} onChange={(event) => { setLoading(true); updateFilter("search", event.target.value); }} placeholder="Search title or message" /></div>
        <Select aria-label="Class" value={filters.classId} onChange={(event) => { setLoading(true); updateFilter("classId", event.target.value); }}><option value="">All classes</option>{classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} - {schoolClass.section}</option>)}</Select>
        <Select aria-label="Audience" value={filters.type} onChange={(event) => { setLoading(true); updateFilter("type", event.target.value); }}><option value="">All audiences</option><option value="all_students">All students</option><option value="all_teachers">All teachers</option><option value="class">Class</option><option value="individual">Individual</option></Select>
        <Input label="Start date" type="date" aria-label="Start date" value={filters.startDate} onChange={(event) => { setLoading(true); updateFilter("startDate", event.target.value); }} />
        <Input label="End date" type="date" aria-label="End date" value={filters.endDate} onChange={(event) => { setLoading(true); updateFilter("endDate", event.target.value); }} />
      </Card>

      <Card className="overflow-hidden">
        {loading ? <TableSkeleton rows={6} columns={isAdmin ? 6 : 5} /> : data.length === 0 ? <EmptyState icon={<FiBell />} title="No notifications" description="No notifications match these filters." /> : (
          <Table className="min-w-[850px]">
            <TableHead><TableRow><TableCell header>Notification</TableCell><TableCell header>Audience</TableCell><TableCell header>Sent by</TableCell><TableCell header>Delivery</TableCell><TableCell header>Date</TableCell>{isAdmin && <TableCell header className="text-right">Action</TableCell>}</TableRow></TableHead>
            <TableBody>
              {data.map((notification) => (
                <TableRow key={notification._id}>
                  <TableCell><p className="max-w-md font-semibold text-slate-900 dark:text-white">{notification.title}</p><p className="mt-1 line-clamp-2 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{notification.message}</p></TableCell>
                  <TableCell><Badge variant="primary">{audienceLabel[notification.type] || notification.type}</Badge>{notification.classId && <p className="mt-1 text-xs text-slate-500">{notification.classId.className} - {notification.classId.section}</p>}<p className="mt-1 text-xs text-slate-400">{notification.recipients?.length || 0} recipients</p></TableCell>
                  <TableCell>{notification.sender?.name || "School"}</TableCell>
                  <TableCell><div className="space-y-1 text-xs text-slate-500">{(notification.channels || []).includes("inApp") && <p>Dashboard · saved</p>}{["email", "whatsapp"].filter((channel) => (notification.channels || []).includes(channel)).map((channel) => { const delivery = notification.deliverySummary?.[channel] || {}; return <div key={channel}><p className="capitalize">{channel} · {delivery.sent || 0} sent · {delivery.failed || 0} failed · {delivery.unavailable || 0} unavailable</p>{delivery.unavailableReason && <p className="text-amber-700 dark:text-amber-300">{delivery.unavailableReason}</p>}{(delivery.errors || []).map((message, index) => <p key={`${channel}-error-${index}`} className="text-danger">{message}</p>)}</div>; })}</div></TableCell>
                  <TableCell className="whitespace-nowrap">{new Date(notification.createdAt).toLocaleString()}</TableCell>
                  {isAdmin && <TableCell><Can module="notifications" action="delete"><IconButton icon={<FiTrash2 aria-hidden="true" />} aria-label={`Delete ${notification.title}`} variant="danger" size="sm" onClick={() => setDeleteTarget(notification)} /></Can></TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 dark:border-slate-800"><p className="text-sm text-slate-500">Page {filters.page} of {totalPages}</p><div className="flex gap-2"><Button variant="outline" size="sm" disabled={filters.page <= 1 || loading} onClick={() => { setLoading(true); setFilters((current) => ({ ...current, page: current.page - 1 })); }}>Previous</Button><Button variant="outline" size="sm" disabled={filters.page >= totalPages || loading} onClick={() => { setLoading(true); setFilters((current) => ({ ...current, page: current.page + 1 })); }}>Next</Button></div></footer>
      </Card>
      <ConfirmPopup
        visible={Boolean(deleteTarget)}
        onHide={() => setDeleteTarget(null)}
        header="Delete notification record?"
        message={`This will permanently delete "${deleteTarget?.title || "this notification"}" from history.`}
        acceptLabel="Delete"
        accept={deleteNotification}
      />
    </section>
  );
}
