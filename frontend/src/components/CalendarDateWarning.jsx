import { useEffect, useState } from "react";
import API from "../services/api";

export default function CalendarDateWarning({ date, classId, purpose = "this date" }) {
  const [dayOff, setDayOff] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setDayOff(null);
    setError("");
    if (!date) return undefined;
    const params = { date };
    if (classId) params.classId = classId;
    API.get("/events/date-warning", { params })
      .then((response) => {
        if (active) setDayOff(response.data.data || null);
      })
      .catch((requestError) => {
        if (!active || requestError.response?.status === 403) return;
        setError(requestError.response?.data?.message || "Unable to check the school calendar.");
      });
    return () => { active = false; };
  }, [classId, date]);

  if (error) return <p role="status" className="text-sm text-muted">{error}</p>;
  if (!dayOff) return null;
  return (
    <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
      {dayOff.isHoliday ? "Holiday" : "Weekly off"}: {dayOff.title}. {purpose} falls on a non-working day.
    </p>
  );
}
