import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiCalendar } from "react-icons/fi";
import API from "../services/api";
import Card from "./ui/Card";
import Badge from "./ui/Badge";
import EmptyState from "./ui/EmptyState";
import { Skeleton } from "./ui/Skeleton";

const dateLabel = (value) => {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

export default function UpcomingEventsCard({ portalUser = false }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const eventsPath = portalUser ? "/portal/events" : "/events";

  useEffect(() => {
    let active = true;
    API.get("/events/upcoming")
      .then((response) => {
        if (active) {
          const result = response.data.data;
          setEvents(Array.isArray(result) ? result : []);
          setError("");
        }
      })
      .catch((error) => {
        if (!active) return;
        if (error.response?.data?.code === "MODULE_NOT_INCLUDED") setAvailable(false);
        else setError(error.response?.data?.message || "Unable to load upcoming events.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [retry]);

  if (!available) return null;
  return (
    <Card className="overflow-hidden">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4">
        <div>
          <h2 className="font-semibold text-[var(--color-text)]">Upcoming events</h2>
          <p className="mt-1 text-sm text-muted">Holidays and school dates</p>
        </div>
        <Link to={eventsPath} className="text-sm font-semibold text-primary-700 dark:text-primary-300">View calendar</Link>
      </header>
      {loading ? (
        <div className="space-y-3 p-5" aria-busy="true">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : error ? (
        <EmptyState
          icon={<FiCalendar />}
          title="Upcoming events unavailable"
          description={error}
          action={<button type="button" className="text-sm font-semibold text-primary-700 dark:text-primary-300" onClick={() => { setLoading(true); setRetry((value) => value + 1); }}>Retry</button>}
        />
      ) : events.length ? (
        <div className="divide-y divide-[var(--color-border)]">
          {events.map((event) => (
            <Link key={event._id} to={eventsPath} className="flex items-center gap-3 px-5 py-3.5 hover:bg-[var(--color-app-bg)]">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
                <FiCalendar aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--color-text)]">{event.title}</span>
              <Badge variant={event.isHoliday ? "warning" : "neutral"}>{event.isHoliday ? "Holiday" : event.type}</Badge>
              <time className="shrink-0 text-xs text-muted">{dateLabel(event.startDate)}</time>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState icon={<FiCalendar />} title="No upcoming events" description="New school events and holidays will appear here." />
      )}
    </Card>
  );
}
