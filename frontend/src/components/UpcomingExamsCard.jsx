import { useEffect, useState } from "react";
import { FiCalendar, FiClock } from "react-icons/fi";
import API from "../services/api";
import { usePermission } from "../features/auth/permissions";
import Card from "./ui/Card";
import EmptyState from "./ui/EmptyState";
import { Skeleton } from "./ui/Skeleton";
import StatusBadge from "./UI/StatusBadge";

export default function UpcomingExamsCard() {
  const canView = usePermission("exams", "view");
  const [exams, setExams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!canView) return undefined;
    let active = true;
    API.get("/exams", { params: { page: 1, limit: 100 } })
      .then((response) => {
        if (!active) return;
        const now = new Date();
        const upcoming = (response.data.data || [])
          .filter((exam) => new Date(exam.startDate) >= new Date(now.toDateString()) && exam.status !== "published")
          .sort((left, right) => new Date(left.startDate) - new Date(right.startDate))
          .slice(0, 5);
        setExams(upcoming);
        setError("");
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || "Unable to load upcoming exams");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [canView]);

  if (!canView) return null;
  return (
    <Card className="p-4 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-section-title font-semibold text-[var(--color-text)]">Upcoming exams</h2>
          <p className="mt-1 text-sm text-muted">The next scheduled assessments</p>
        </div>
        <FiCalendar className="text-[var(--color-primary)]" aria-hidden="true" />
      </div>
      {loading ? (
        <div className="space-y-3" role="status" aria-label="Loading upcoming exams">
          {[1, 2, 3].map((item) => <Skeleton key={item} className="h-12 w-full" />)}
        </div>
      ) : error ? (
        <p role="alert" className="text-sm text-danger">{error}</p>
      ) : exams.length ? (
        <ul className="divide-y divide-[var(--color-border)]">
          {exams.map((exam) => (
            <li key={exam._id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[var(--color-text)]">{exam.name}</p>
                <p className="mt-1 flex items-center gap-1 text-xs text-muted">
                  <FiClock aria-hidden="true" />
                  {exam.classId?.className} · {exam.classId?.section} · {new Date(exam.startDate).toLocaleDateString()}
                </p>
              </div>
              <StatusBadge tone={exam.status === "ongoing" ? "warning" : "info"}>{exam.examTypeId?.name || exam.status}</StatusBadge>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No upcoming exams" description="Scheduled exams for this academic year will appear here." />
      )}
    </Card>
  );
}
