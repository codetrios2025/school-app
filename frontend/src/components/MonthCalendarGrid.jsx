import { useMemo } from "react";

const dateText = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const startOfWeek = (date) => {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  first.setDate(first.getDate() - first.getDay());
  return first;
};
const weekDays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function MonthCalendarGrid({
  month,
  renderDay,
  renderDayLabel,
  getDayClassName,
  onDayClick,
  today = "",
}) {
  const dates = useMemo(() => {
    const first = startOfWeek(month);
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(first);
      date.setDate(first.getDate() + index);
      return dateText(date);
    });
  }, [month]);

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="grid grid-cols-7 border-b border-[var(--color-border)]">
          {weekDays.map((day) => (
            <div key={day} className="px-2 py-3 text-center text-xs font-semibold text-muted">{day}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {dates.map((date) => {
            const parsedDate = new Date(`${date}T00:00:00`);
            const isCurrentMonth = parsedDate.getMonth() === month.getMonth() &&
              parsedDate.getFullYear() === month.getFullYear();
            const meta = { isCurrentMonth, weekday: parsedDate.getDay() };
            const cellClassName = [
              "min-h-28 border-b border-r border-[var(--color-border)] p-1.5 text-left",
              !isCurrentMonth ? "bg-[var(--color-app-bg)]/60 text-muted" : "",
              date === today ? "ring-1 ring-inset ring-[var(--color-accent)]" : "",
              getDayClassName?.(date, meta) || "",
            ].filter(Boolean).join(" ");
            const dayContent = renderDay?.(date, meta);
            const dayLabel = renderDayLabel?.(date, meta);
            const dateLabel = parsedDate.toLocaleDateString(undefined, {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            });

            return onDayClick ? (
              <button
                key={date}
                type="button"
                aria-label={dateLabel}
                onClick={() => onDayClick(date, meta)}
                className={`w-full ${cellClassName}`}
              >
                <span className="mb-1 flex items-center justify-between gap-2">
                  <time className="text-xs font-medium" dateTime={date}>{parsedDate.getDate()}</time>
                  {dayLabel}
                </span>
                {dayContent}
              </button>
            ) : (
              <div key={date} className={cellClassName}>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <time className="text-xs font-medium" dateTime={date}>{parsedDate.getDate()}</time>
                  {dayLabel}
                </div>
                {dayContent}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
