import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { FiClock } from "react-icons/fi";
import API from "../services/api";
import Card from "./ui/Card";
import EmptyState from "./ui/EmptyState";
import { Skeleton } from "./ui/Skeleton";
import StatusBadge from "./UI/StatusBadge";
import SecondaryButton from "./UI/SecondaryButton";
import { usePermission } from "../features/auth/permissions";

const localDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export default function TodayScheduleCard() {
  const canView = usePermission("timetable", "view");
  const selectedYearId = useSelector((state) => state.academicYear.selectedYearId);
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!canView) return undefined;
    let active = true;
    API.get("/timetable/today", { params: { date: localDate() } })
      .then((response) => {
        if (!active) return;
        setSchedule(response.data.data);
        setError("");
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || "Unable to load today's schedule");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [canView, retry, selectedYearId]);

  if (!canView) return null;
  return (
    <Card className="p-4 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-section-title font-semibold text-[var(--color-text)]">Today’s schedule</h2>
          <p className="mt-1 text-sm text-muted">Your classes and substitutions for today</p>
        </div>
        <FiClock className="text-[var(--color-primary)]" aria-hidden="true" />
      </div>
      {loading ? (
        <div className="space-y-3" role="status" aria-label="Loading today's schedule">
          {[1, 2, 3].map((item) => <Skeleton key={item} className="h-12 w-full" />)}
        </div>
      ) : error ? (
        <div role="alert" className="space-y-3 text-sm text-danger">
          <p>{error}</p>
          <SecondaryButton onClick={() => {
            setLoading(true);
            setRetry((current) => current + 1);
          }}>Try again</SecondaryButton>
        </div>
      ) : schedule?.entries?.length ? (
        <ol className="divide-y divide-[var(--color-border)]">
          {schedule.entries.map((entry) => (
            <li key={`${entry._id}-${entry.isSubstitution ? "sub" : "regular"}`} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="font-semibold text-[var(--color-text)]">
                  {entry.period?.name || `Period ${entry.periodOrder}`} · {entry.subjectId?.name || "Subject"}
                </p>
                <p className="mt-1 text-sm text-muted">
                  {entry.classId?.className} · {entry.classId?.section}
                  {entry.room ? ` · Room ${entry.room}` : ""}
                  {entry.period?.startTime ? ` · ${entry.period.startTime}–${entry.period.endTime}` : ""}
                </p>
              </div>
              {entry.isSubstitution && <StatusBadge tone="warning">Substitution</StatusBadge>}
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState title="No periods scheduled today" description="Your timetable is clear for today." />
      )}
    </Card>
  );
}
