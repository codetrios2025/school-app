import { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { FiCalendar, FiChevronLeft, FiChevronRight, FiDownload, FiEdit2, FiPlus, FiSend, FiTrash2, FiUpload } from "react-icons/fi";
import API from "../services/api";
import {
  Badge,
  Button,
  Card,
  ConfirmPopup,
  EmptyState,
  FormDialog,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  Tabs,
} from "../components/UI";
import MonthCalendarGrid from "../components/MonthCalendarGrid";
import { notify } from "../utils/toast.jsx";

const eventTypes = ["holiday", "exam", "event", "meeting", "ptm", "sports", "other"];
const audienceOptions = [
  ["all", "Everyone"],
  ["teachers", "Teachers"],
  ["students_parents", "Students and parents"],
  ["selected_classes", "Selected classes"],
];
const initialForm = {
  title: "",
  description: "",
  type: "event",
  startDate: "",
  endDate: "",
  allDay: true,
  startTime: "",
  endTime: "",
  audience: "all",
  classIds: [],
  color: "#2563eb",
  location: "",
  applyToAllBranches: false,
};

const dateText = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
const parseDate = (value) => new Date(`${value}T00:00:00`);
const lastDateOfMonth = (date) => new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
const startOfWeek = (date) => {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() - result.getDay());
  return result;
};
const eventIncludesDate = (event, date) => event.startDate <= date && event.endDate >= date;
const typeTones = {
  holiday: "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100",
  exam: "border-violet-300 bg-violet-50 text-violet-950 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-100",
  event: "border-primary-200 bg-primary-50 text-primary-950 dark:border-primary-800 dark:bg-primary-950/40 dark:text-primary-100",
  meeting: "border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100",
  ptm: "border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100",
  sports: "border-orange-300 bg-orange-50 text-orange-950 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-100",
  other: "border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-text)]",
};
const csvRows = (text) => {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return [];
  const parseLine = (line) => {
    const values = [];
    let value = "";
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (character === '"' && line[index + 1] === '"' && quoted) {
        value += '"';
        index += 1;
      } else if (character === '"') quoted = !quoted;
      else if (character === "," && !quoted) {
        values.push(value.trim());
        value = "";
      } else value += character;
    }
    values.push(value.trim());
    return values;
  };
  const headers = parseLine(lines[0]).map((header) => header.toLowerCase());
  return lines.slice(1).map((line) => {
    const values = parseLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, values[index] || ""]));
  });
};
const validIsoDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const date = parseDate(value);
  return !Number.isNaN(date.getTime()) && dateText(date) === value;
};
const getApiMessage = (error, fallback) => error.response?.data?.message || fallback;

export default function EventsPage({ readOnly = false }) {
  const user = useSelector((state) => state.auth.user);
  const selectedYearId = useSelector((state) => state.academicYear.selectedYearId);
  const navigate = useNavigate();
  const isOrgAdmin = user?.roleName === "Org Admin";
  const canManage = !readOnly && ["Org Admin", "Admin", "Branch Admin", "Principal"].includes(user?.roleName);
  const [anchor, setAnchor] = useState(() => new Date());
  const [view, setView] = useState("month");
  const [typeFilter, setTypeFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [events, setEvents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [weeklyOffs, setWeeklyOffs] = useState({ weekdays: [], nthWeekdays: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [editingId, setEditingId] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [csvPreview, setCsvPreview] = useState(null);
  const [importing, setImporting] = useState(false);

  const range = useMemo(() => {
    if (view === "week") {
      const start = startOfWeek(anchor);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      return { from: dateText(start), to: dateText(end) };
    }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const last = new Date(anchor.getFullYear(), anchor.getMonth(), lastDateOfMonth(anchor));
    if (view === "month") {
      first.setDate(first.getDate() - first.getDay());
      last.setDate(last.getDate() + (6 - last.getDay()));
    }
    return { from: dateText(first), to: dateText(last) };
  }, [anchor, view]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const params = { ...range };
      if (typeFilter) params.type = typeFilter;
      if (classFilter) params.classId = classFilter;
      const requests = [
        API.get("/events", { params }),
        API.get("/events/classes"),
        API.get("/events/weekly-offs"),
      ];
      const [eventResponse, classResponse, weeklyResponse] = await Promise.all(requests);
      setEvents(eventResponse.data.data || []);
      setClasses(classResponse.data.data || []);
      setWeeklyOffs(weeklyResponse.data.data || { weekdays: [], nthWeekdays: [] });
    } catch (error) {
      setLoadError(getApiMessage(error, "Unable to load the school calendar."));
    } finally {
      setLoading(false);
    }
  }, [classFilter, range, typeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(loadData, 0);
    return () => window.clearTimeout(timer);
  }, [loadData, selectedYearId]);

  const openForm = (type = "event", event = null) => {
    setEditingId(event?._id || "");
    setForm(event
      ? {
          ...initialForm,
          ...event,
          classIds: (event.classIds || []).map((id) => String(id._id || id)),
          applyToAllBranches: event.branchId == null && isOrgAdmin,
        }
      : {
          ...initialForm,
          type,
          startDate: dateText(anchor),
          endDate: dateText(anchor),
        });
    setDialogOpen(true);
  };

  const saveEvent = async () => {
    const payload = {
      ...form,
      classIds: form.audience === "selected_classes" ? form.classIds : [],
      isHoliday: form.type === "holiday",
    };
    setSaving(true);
    try {
      if (editingId) await API.put(`/events/${editingId}`, payload);
      else await API.post("/events", payload);
      notify.success(editingId ? "Event updated." : "Event created.");
      setDialogOpen(false);
      setEditingId("");
      await loadData();
      return true;
    } catch (error) {
      notify.error(getApiMessage(error, "Unable to save this event."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const confirmAction = async () => {
    if (!confirmTarget) return;
    try {
      if (confirmTarget.action === "delete") await API.delete(`/events/${confirmTarget.event._id}`);
      else await API.patch(`/events/${confirmTarget.event._id}/cancel`);
      notify.success(confirmTarget.action === "delete" ? "Event deleted." : "Event cancelled.");
      setConfirmTarget(null);
      await loadData();
    } catch (error) {
      notify.error(getApiMessage(error, "Unable to update this event."));
    }
  };

  const handleCsv = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rows = csvRows(String(reader.result || ""));
      const parsed = rows.map((row, index) => {
        const startDate = row.startdate || row.start_date || row.date || "";
        const endDate = row.enddate || row.end_date || startDate;
        const title = row.title || row.name || "";
        const errors = [];
        if (!title.trim()) errors.push("Title is required");
        if (!validIsoDate(startDate) || !validIsoDate(endDate) || endDate < startDate) errors.push("Use valid YYYY-MM-DD dates");
        return {
          title: title.trim(),
          startDate,
          endDate,
          description: row.description || "",
          audience: row.audience || "all",
          errors,
          rowNumber: index + 2,
        };
      });
      setCsvPreview(parsed);
      if (!parsed.length) notify.warning("The CSV has headers but no holiday rows.");
    };
    reader.onerror = () => notify.error("Unable to read the selected CSV file.");
    reader.readAsText(file);
    event.target.value = "";
  };

  const importCsv = async () => {
    const validRows = (csvPreview || []).filter((row) => row.errors.length === 0);
    if (!validRows.length) return;
    setImporting(true);
    try {
      await API.post("/events/import", {
        events: validRows.map(({ title, startDate, endDate, description, audience }) => ({
          title,
          startDate,
          endDate,
          description,
          audience: audienceOptions.some(([value]) => value === audience) ? audience : "all",
        })),
      });
      notify.success(`${validRows.length} holiday${validRows.length === 1 ? "" : "s"} imported.`);
      setCsvPreview(null);
      await loadData();
    } catch (error) {
      notify.error(getApiMessage(error, "Unable to import holidays."));
    } finally {
      setImporting(false);
    }
  };

  const visibleEvents = events.filter((event) =>
    (!typeFilter || event.type === typeFilter) &&
    (!classFilter || !event.classIds?.length || event.classIds.some((id) => String(id._id || id) === classFilter)));
  const weekDays = useMemo(() => {
    const start = startOfWeek(anchor);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return dateText(date);
    });
  }, [anchor]);
  const eventClassOptions = classes;
  const title = view === "list"
    ? anchor.toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : view === "week"
      ? `${parseDate(range.from).toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${parseDate(range.to).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
      : anchor.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  const shiftRange = (amount) => {
    setAnchor((current) => new Date(
      current.getFullYear(),
      current.getMonth() + (view === "week" ? 0 : amount),
      current.getDate() + (view === "week" ? amount * 7 : 0),
    ));
  };

  const sendNotice = (event) => {
    navigate("/communication", {
      state: {
        eventCompose: {
          title: event.title,
          body: `${event.title}\n${event.startDate}${event.endDate !== event.startDate ? ` – ${event.endDate}` : ""}${event.description ? `\n\n${event.description}` : ""}`,
          audienceType: event.audience === "all" ? "all" : event.classIds?.length ? "class" : "role",
          role: event.audience === "teachers" ? "teachers" : "parents",
          classId: event.classIds?.[0]?._id || event.classIds?.[0] || "",
        },
      },
    });
  };

  const renderEvent = (event, compact = false) => (
    <article key={event._id} className={`rounded-lg border p-2 ${typeTones[event.type] || typeTones.other}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold">{event.title}</p>
          {!compact && <p className="mt-1 text-[11px] capitalize opacity-80">{event.type}{event.startTime ? ` · ${event.startTime}` : ""}</p>}
        </div>
        {event.isHoliday && <Badge variant="warning">Holiday</Badge>}
      </div>
      {canManage && (
        <div className="mt-1 flex flex-wrap gap-1">
          <button type="button" className="rounded p-1 text-xs hover:bg-black/5" aria-label={`Edit ${event.title}`} onClick={() => openForm(event.type, event)}><FiEdit2 /></button>
          <button type="button" className="rounded p-1 text-xs hover:bg-black/5" aria-label={`Send notice for ${event.title}`} onClick={() => sendNotice(event)}><FiSend /></button>
          {event.status !== "cancelled" && <button type="button" className="rounded p-1 text-xs hover:bg-black/5" aria-label={`Cancel ${event.title}`} onClick={() => setConfirmTarget({ event, action: "cancel" })}><FiTrash2 /></button>}
        </div>
      )}
    </article>
  );

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Events & Holidays"
        description="School calendar, holidays, exams, and important dates."
        breadcrumbs={["School Management", "Events & Holidays"]}
        actions={canManage && (
          <>
            <Button variant="outline" onClick={() => openForm("holiday")}><FiPlus /> Add Holiday</Button>
            <Button onClick={() => openForm("event")}><FiPlus /> Add Event</Button>
          </>
        )}
      />

      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" aria-label="Previous period" onClick={() => shiftRange(-1)}><FiChevronLeft /></Button>
            <Button variant="outline" size="sm" aria-label="Next period" onClick={() => shiftRange(1)}><FiChevronRight /></Button>
            <Button variant="ghost" size="sm" onClick={() => setAnchor(new Date())}>Today</Button>
            <h2 className="ml-1 font-semibold text-[var(--color-text)]">{title}</h2>
          </div>
          <Tabs
            tabs={[{ value: "month", label: "Month" }, { value: "week", label: "Week" }, { value: "list", label: "List" }]}
            value={view}
            onChange={setView}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select aria-label="Filter by event type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
            <option value="">All event types</option>
            {eventTypes.map((type) => <option key={type} value={type}>{type[0].toUpperCase() + type.slice(1)}</option>)}
          </Select>
          <Select aria-label="Filter by class" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
            <option value="">All classes</option>
            {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} · {schoolClass.section}</option>)}
          </Select>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm font-medium hover:bg-[var(--color-app-bg)]">
              <FiUpload aria-hidden="true" /> Import holiday CSV
              <input aria-label="Import holiday CSV" type="file" accept=".csv,text/csv" className="sr-only" onChange={handleCsv} />
            </label>
            <a className="inline-flex items-center gap-2 text-sm text-muted hover:text-[var(--color-text)]" href={`data:text/csv;charset=utf-8,${encodeURIComponent("title,startDate,endDate,description\nWinter Break,2026-12-20,2026-12-31,School closed")}`} download="holiday-template.csv">
              <FiDownload aria-hidden="true" /> CSV template
            </a>
            <span className="text-xs text-muted">Weekly offs: {weeklyOffs.weekdays.length || weeklyOffs.nthWeekdays.length
              ? [...weeklyOffs.weekdays.map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]), ...weeklyOffs.nthWeekdays.map((item) => `${item.occurrence}${["th", "st", "nd", "rd", "th"][item.occurrence]} ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][item.weekday]}`)].join(", ")
              : "None configured"}</span>
          </div>
        )}
      </Card>

      {loading ? (
        <Card className="p-8" aria-busy="true"><div className="h-64 animate-pulse rounded-xl bg-[var(--color-app-bg)]" /></Card>
      ) : loadError ? (
        <Card><EmptyState title="Calendar unavailable" description={loadError} action={<Button variant="outline" onClick={loadData}>Retry</Button>} /></Card>
      ) : view === "list" ? (
        <Card className="divide-y divide-[var(--color-border)] overflow-hidden">
          {visibleEvents.length ? visibleEvents.map((event) => (
            <div key={event._id} className="flex flex-wrap items-center gap-3 p-4 sm:px-6">
              <div className="min-w-[7rem] text-sm font-medium text-muted">{event.startDate}{event.endDate !== event.startDate ? ` – ${event.endDate}` : ""}</div>
              <div className="min-w-0 flex-1">{renderEvent(event)}</div>
              <StatusBadge>{event.status}</StatusBadge>
              {canManage && <Button variant="ghost" size="sm" aria-label={`Delete ${event.title}`} onClick={() => setConfirmTarget({ event, action: "delete" })}><FiTrash2 /></Button>}
            </div>
          )) : <EmptyState icon={<FiCalendar />} title="No events in this period" description="Try another month or add an event." />}
        </Card>
      ) : view === "month" ? (
        <Card className="p-2 sm:p-4">
          <MonthCalendarGrid
            month={anchor}
            getDayClassName={(date, meta) => {
              const isWeeklyOff = weeklyOffs.weekdays.includes(meta.weekday) || weeklyOffs.nthWeekdays.some((item) =>
                item.weekday === meta.weekday && item.occurrence === Math.floor((parseDate(date).getDate() - 1) / 7) + 1);
              return isWeeklyOff ? "bg-amber-50/60 dark:bg-amber-950/10" : "";
            }}
            renderDayLabel={(date, meta) => {
              const isWeeklyOff = weeklyOffs.weekdays.includes(meta.weekday) || weeklyOffs.nthWeekdays.some((item) =>
                item.weekday === meta.weekday && item.occurrence === Math.floor((parseDate(date).getDate() - 1) / 7) + 1);
              return isWeeklyOff ? <span className="text-[10px] text-muted">Off</span> : null;
            }}
            renderDay={(date) => {
              const dayEvents = visibleEvents.filter((event) => eventIncludesDate(event, date));
              return (
                <div className="space-y-1">
                  {dayEvents.slice(0, 3).map((event) => renderEvent(event, true))}
                  {dayEvents.length > 3 && <p className="px-1 text-[10px] text-muted">+{dayEvents.length - 3} more</p>}
                </div>
              );
            }}
          />
        </Card>
      ) : (
        <Card className="overflow-x-auto p-2 sm:p-4">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-7 border-b border-[var(--color-border)]">
              {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day) => <div key={day} className="px-2 py-3 text-center text-xs font-semibold text-muted">{day}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {weekDays.map((date) => {
                const dayEvents = visibleEvents.filter((event) => eventIncludesDate(event, date));
                const weekday = parseDate(date).getDay();
                const isWeeklyOff = weeklyOffs.weekdays.includes(weekday) || weeklyOffs.nthWeekdays.some((item) =>
                  item.weekday === weekday && item.occurrence === Math.floor((parseDate(date).getDate() - 1) / 7) + 1);
                return (
                  <div key={date} className={`min-h-28 border-b border-r border-[var(--color-border)] p-1.5 ${isWeeklyOff ? "bg-amber-50/60 dark:bg-amber-950/10" : ""}`}>
                    <div className="mb-1 flex items-center justify-between">
                      <time className="text-xs font-medium" dateTime={date}>{Number(date.slice(-2))}</time>
                      {isWeeklyOff && <span className="text-[10px] text-muted">Off</span>}
                    </div>
                    <div className="space-y-1">
                      {dayEvents.slice(0, 8).map((event) => renderEvent(event))}
                      {dayEvents.length > 8 && <p className="px-1 text-[10px] text-muted">+{dayEvents.length - 8} more</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      <FormDialog
        visible={dialogOpen}
        onHide={() => { setDialogOpen(false); setEditingId(""); }}
        title={editingId ? "Edit event" : form.type === "holiday" ? "Add holiday" : "Add event"}
        subtitle="Dates and audience are validated before saving."
        size="lg"
        onSubmit={saveEvent}
        saving={saving}
        submitLabel={editingId ? "Save event" : "Create event"}
      >
        <Input label="Title" name="title" value={form.title} maxLength={160} required onChange={(event) => setForm({ ...form, title: event.target.value })} />
        <Select label="Type" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })}>
          {eventTypes.map((type) => <option key={type} value={type}>{type[0].toUpperCase() + type.slice(1)}</option>)}
        </Select>
        <Input label="Start date" type="date" value={form.startDate} required onChange={(event) => setForm({ ...form, startDate: event.target.value, endDate: form.endDate < event.target.value ? event.target.value : form.endDate })} />
        <Input label="End date" type="date" value={form.endDate} min={form.startDate} required onChange={(event) => setForm({ ...form, endDate: event.target.value })} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.allDay} onChange={(event) => setForm({ ...form, allDay: event.target.checked })} /> All day</label>
        {!form.allDay && (
          <>
            <Input label="Start time" type="time" value={form.startTime} required onChange={(event) => setForm({ ...form, startTime: event.target.value })} />
            <Input label="End time" type="time" value={form.endTime} required onChange={(event) => setForm({ ...form, endTime: event.target.value })} />
          </>
        )}
        <Select label="Audience" value={form.audience} onChange={(event) => setForm({ ...form, audience: event.target.value })}>
          {audienceOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        {form.audience === "selected_classes" && (
          <label className="block">
            <span className="premium-field-label mb-1.5 block">Classes</span>
            <select multiple value={form.classIds} onChange={(event) => setForm({ ...form, classIds: [...event.target.selectedOptions].map((option) => option.value) })} className="premium-form-control min-h-28 w-full rounded-[var(--radius-control)] border px-3.5 py-2 text-sm" required>
              {eventClassOptions.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{schoolClass.className} · {schoolClass.section}</option>)}
            </select>
          </label>
        )}
        <Input label="Location" value={form.location} maxLength={200} onChange={(event) => setForm({ ...form, location: event.target.value })} />
        <Input label="Color" type="color" value={form.color} onChange={(event) => setForm({ ...form, color: event.target.value })} />
        <label className="block md:col-span-2">
          <span className="premium-field-label mb-1.5 block">Description</span>
          <textarea value={form.description} maxLength={4000} rows={4} onChange={(event) => setForm({ ...form, description: event.target.value })} className="premium-form-control w-full rounded-[var(--radius-control)] border px-3.5 py-3 text-sm" />
        </label>
        {isOrgAdmin && (
          <label className="flex items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={form.applyToAllBranches} onChange={(event) => setForm({ ...form, applyToAllBranches: event.target.checked })} /> Apply to all branches</label>
        )}
      </FormDialog>

      <FormDialog
        visible={Boolean(csvPreview)}
        onHide={() => setCsvPreview(null)}
        title="Preview holiday import"
        subtitle="Invalid rows are excluded. Review the preview before importing."
        size="lg"
        onSubmit={async () => { await importCsv(); return true; }}
        saving={importing}
        submitLabel={`Import ${(csvPreview || []).filter((row) => !row.errors.length).length} holidays`}
        submitDisabled={!(csvPreview || []).some((row) => !row.errors.length)}
      >
        <div className="max-h-80 space-y-2 overflow-auto md:col-span-2">
          {(csvPreview || []).map((row) => (
            <div key={`${row.rowNumber}-${row.title}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] p-3 text-sm">
              <div><p className="font-semibold">{row.title || `Row ${row.rowNumber}`}</p><p className="text-xs text-muted">{row.startDate}{row.endDate !== row.startDate ? ` – ${row.endDate}` : ""}</p></div>
              {row.errors.length ? <StatusBadge tone="danger">{row.errors.join("; ")}</StatusBadge> : <StatusBadge tone="success">Ready</StatusBadge>}
            </div>
          ))}
          {!csvPreview?.length && <EmptyState title="No rows found" description="Choose a CSV with title and startDate columns." />}
        </div>
      </FormDialog>

      <ConfirmPopup
        visible={Boolean(confirmTarget)}
        onHide={() => setConfirmTarget(null)}
        header={confirmTarget?.action === "delete" ? "Delete event?" : "Cancel event?"}
        message={confirmTarget?.action === "delete"
          ? `Delete "${confirmTarget?.event.title}"? This cannot be undone.`
          : `Cancel "${confirmTarget?.event.title}"?`}
        acceptLabel={confirmTarget?.action === "delete" ? "Delete" : "Cancel event"}
        accept={confirmAction}
        reject={() => setConfirmTarget(null)}
      />
    </section>
  );
}
