import {
  addDays,
  eachDayOfInterval,
  format,
  isAfter,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { MarkPad } from "@/components/mark-pad";
import { SwipeRow } from "@/components/swipe-row";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { weekdayName } from "@/lib/rollbook/days";
import { subjectTeacherLabel, summarizeAttendanceByDate } from "@/lib/rollbook/derive";
import { useRollbookMutations } from "@/lib/rollbook/queries";
import type {
  AttendanceEntry,
  AttendanceStatus,
  Holiday,
  Period,
  Semester,
  Subject,
} from "@/lib/rollbook/types";
import { useMonthCursor } from "@/lib/use-client-date";
import { undoToast } from "@/lib/use-undo-toast";
import { cn, localISODate, parseISODate } from "@/lib/utils";

const STATUS_META: Record<AttendanceStatus, { label: string; badgeClass: string }> = {
  present: { label: "Present", badgeClass: "bg-safe/15 text-safe" },
  absent: { label: "Absent", badgeClass: "bg-warn/15 text-warn" },
  holiday: { label: "Holiday", badgeClass: "bg-line text-ink-soft" },
  cancelled: { label: "Not held", badgeClass: "bg-line text-ink-faint" },
};

export function SubjectAttendanceCalendar({
  subject,
  periods,
  activePeriods,
  attendance,
  routines,
  holidays,
  classesOver,
}: {
  subject: Subject;
  periods: Period[];
  activePeriods: Period[];
  attendance: AttendanceEntry[];
  routines: Semester[];
  holidays: Holiday[];
  classesOver: boolean;
}) {
  const mut = useRollbookMutations();
  const { today, iso, date, prevMonth, nextMonth, selectDay } = useMonthCursor();
  const [focus, setFocus] = useState<string | null>(null);
  const selected = focus ?? iso ?? today;

  const days = useMemo(() => {
    if (!date) return [];
    const start = startOfWeek(startOfMonth(date), { weekStartsOn: 1 });
    const end = addDays(start, 41);
    return eachDayOfInterval({ start, end });
  }, [date]);

  const summaryByDate = useMemo(
    () => summarizeAttendanceByDate(attendance),
    [attendance],
  );

  const scheduledDays = useMemo(
    () => new Set(activePeriods.map((p) => p.dayOfWeek)),
    [activePeriods],
  );

  if (!selected || !today) {
    return <div className="h-64 animate-pulse rounded-[var(--radius-xl)] bg-line/60" />;
  }

  const selectedIso = selected;
  const todayIso = today;
  const selectedDate = parseISODate(selectedIso);
  const jsDay = selectedDate.getDay();
  const monthStart = date ? startOfMonth(date) : parseISODate(selectedIso);
  const monthPrefix = format(monthStart, "yyyy-MM");
  const inMonth = (d: Date) => d.getMonth() === monthStart.getMonth();
  const future = isAfter(parseISODate(selectedIso), parseISODate(todayIso));

  // Month-level totals for this subject
  let monthPresent = 0;
  let monthAbsent = 0;
  let monthHoliday = 0;
  let monthCancelled = 0;
  for (const a of attendance) {
    if (a.date.slice(0, 7) !== monthPrefix) continue;
    if (a.status === "present") monthPresent += 1;
    else if (a.status === "absent") monthAbsent += 1;
    else if (a.status === "holiday") monthHoliday += 1;
    else if (a.status === "cancelled") monthCancelled += 1;
  }
  const monthParts: string[] = [];
  if (monthPresent > 0) monthParts.push(`${monthPresent} present`);
  if (monthAbsent > 0) monthParts.push(`${monthAbsent} absent`);
  if (monthHoliday > 0) monthParts.push(`${monthHoliday} holiday`);
  if (monthCancelled > 0) monthParts.push(`${monthCancelled} not held`);

  const dayScheduledPeriods =
    jsDay === 0
      ? []
      : activePeriods
          .filter((p) => p.dayOfWeek === jsDay)
          .sort((a, b) => a.periodNumber - b.periodNumber);
  const activePeriodIds = new Set(activePeriods.map((p) => p.id));

  const marksByPeriod = new Map(
    attendance
      .filter((a) => a.date.slice(0, 10) === selectedIso)
      .map((a) => [a.periodId, a.status]),
  );

  const archivedDayMarks = attendance
    .filter((a) => a.date.slice(0, 10) === selectedIso && !activePeriodIds.has(a.periodId))
    .map((a) => {
      const period = periods.find((p) => p.id === a.periodId);
      const routine = period
        ? routines.find((r) => r.id === period.semesterId)
        : undefined;
      return { entry: a, period, routine };
    })
    .sort((a, b) => (a.period?.periodNumber ?? 0) - (b.period?.periodNumber ?? 0));

  const matchingHoliday = holidays.find(
    (h) => h.startDate <= selectedIso && selectedIso <= h.endDate,
  );

  const daySummary = summaryByDate.get(selectedIso);
  const dayParts: string[] = [];
  if (daySummary) {
    if (daySummary.present > 0) dayParts.push(`${daySummary.present} present`);
    if (daySummary.absent > 0) dayParts.push(`${daySummary.absent} absent`);
    if (daySummary.holiday > 0) dayParts.push(`${daySummary.holiday} holiday`);
    if (daySummary.cancelled > 0) dayParts.push(`${daySummary.cancelled} not held`);
  }

  async function mark(periodId: string, status: AttendanceStatus) {
    if (classesOver) {
      toast.error("Marking is closed for this subject.");
      return;
    }
    const prevStatus = marksByPeriod.get(periodId) ?? null;
    try {
      await mut.markAttendance.mutateAsync({ periodId, date: selectedIso, status });
      const label =
        status === "present"
          ? "Marked present"
          : status === "absent"
            ? "Marked absent"
            : status === "holiday"
              ? "Marked holiday"
              : "Marked not held";
      undoToast(`${label}.`, async () => {
        if (prevStatus) {
          await mut.markAttendance.mutateAsync({
            periodId,
            date: selectedIso,
            status: prevStatus,
          });
        } else {
          await mut.clearAttendance.mutateAsync({ periodId, date: selectedIso });
        }
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark.");
    }
  }

  async function clearMark(periodId: string) {
    try {
      await mut.clearAttendance.mutateAsync({ periodId, date: selectedIso });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear mark.");
    }
  }

  return (
    <Card className="p-4">
      {/* Month header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-semibold">
            {format(monthStart, "MMMM yyyy")}
          </h3>
          <p className="text-xs text-ink-faint">
            {monthParts.length > 0
              ? monthParts.join(" · ")
              : "No marks recorded this month"}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {selectedIso !== todayIso && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                selectDay(todayIso);
                setFocus(todayIso);
              }}
            >
              Today
            </Button>
          )}
          <button
            type="button"
            aria-label="Previous month"
            className="grid size-11 place-items-center rounded-[var(--radius-sm)] hover:bg-paper"
            onClick={prevMonth}
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            className="grid size-11 place-items-center rounded-[var(--radius-sm)] hover:bg-paper"
            onClick={nextMonth}
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>

      {/* Weekday headers */}
      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-faint">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>

      {/* Days grid */}
      <div className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          const key = localISODate(d);
          const on = key === selectedIso;
          const isToday = key === todayIso;
          const dayInfo = summaryByDate.get(key);
          const isScheduled = scheduledDays.has(d.getDay());
          const isHoliday = holidays.some((h) => h.startDate <= key && key <= h.endDate);

          const tipParts: string[] = [];
          if (dayInfo?.present) tipParts.push(`${dayInfo.present} present`);
          if (dayInfo?.absent) tipParts.push(`${dayInfo.absent} absent`);
          if (dayInfo?.holiday) tipParts.push(`${dayInfo.holiday} holiday`);
          if (dayInfo?.cancelled) tipParts.push(`${dayInfo.cancelled} not held`);

          return (
            <button
              key={key}
              type="button"
              title={tipParts.join(", ") || undefined}
              onClick={() => {
                selectDay(key);
                setFocus(key);
              }}
              className={cn(
                "flex min-h-11 flex-col items-center justify-center rounded-[var(--radius-sm)] text-sm tabular-nums",
                !inMonth(d) && "text-ink-faint/50",
                on && "bg-accent text-accent-fg",
                !on && isToday && "bg-safe-soft text-safe",
                !on && !isToday && "hover:bg-line/70",
              )}
            >
              {d.getDate()}
              <span className="mt-0.5 flex h-1.5 items-center gap-0.5">
                {dayInfo ? (
                  <>
                    {dayInfo.present > 0 && (
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          on ? "bg-accent-fg" : "bg-safe",
                        )}
                      />
                    )}
                    {dayInfo.absent > 0 && (
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          on ? "bg-accent-fg/80" : "bg-warn",
                        )}
                      />
                    )}
                    {dayInfo.present === 0 &&
                      dayInfo.absent === 0 &&
                      (dayInfo.holiday > 0 || dayInfo.cancelled > 0) && (
                        <span
                          className={cn(
                            "size-1.5 rounded-full",
                            on ? "bg-accent-fg/70" : "bg-ink-faint",
                          )}
                        />
                      )}
                  </>
                ) : isHoliday ? (
                  <span
                    className={cn(
                      "size-1 rounded-full",
                      on ? "bg-accent-fg/70" : "bg-ink-faint/70",
                    )}
                  />
                ) : isScheduled && inMonth(d) ? (
                  <span
                    className={cn(
                      "size-1 rounded-full",
                      on ? "bg-accent-fg/40" : "bg-line-strong",
                    )}
                  />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[11px] text-ink-faint">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-safe" />
          Present
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-warn" />
          Absent
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-ink-faint" />
          Holiday / Not held
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-line-strong" />
          Scheduled
        </span>
      </div>

      {/* Selected date details */}
      <div className="mt-4 border-t border-line pt-4">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <p className="font-display text-base font-semibold">
              {format(selectedDate, "EEEE d MMM yyyy")}
            </p>
            {dayParts.length > 0 ? (
              <p className="text-xs font-medium text-ink-soft">
                {dayParts.join(" · ")}
              </p>
            ) : dayScheduledPeriods.length > 0 && !future ? (
              <p className="text-xs text-ink-faint">Not marked yet</p>
            ) : null}
          </div>
        </div>

        {matchingHoliday && (
          <p className="mb-3 rounded-[var(--radius-sm)] bg-line/50 px-3 py-1.5 text-xs font-medium text-ink-soft">
            Holiday: {matchingHoliday.name}
          </p>
        )}

        {dayScheduledPeriods.length === 0 && archivedDayMarks.length === 0 ? (
          <p className="text-sm text-ink-faint">
            {jsDay === 0
              ? "Sunday — no classes scheduled."
              : `No ${subject.name} classes scheduled on ${weekdayName(jsDay)}.`}
          </p>
        ) : (
          <div className="space-y-3">
            {dayScheduledPeriods.map((p) => {
              const currentStatus = marksByPeriod.get(p.id) ?? null;
              const statusMeta = currentStatus ? STATUS_META[currentStatus] : null;
              const teacher = p.teacherName || subjectTeacherLabel(subject, []);
              const swipeDisabled = future || classesOver || mut.markAttendance.isPending;
              return (
                <SwipeRow
                  key={p.id}
                  disabled={swipeDisabled}
                  onSwipePresent={() => void mark(p.id, "present")}
                  onSwipeAbsent={() => void mark(p.id, "absent")}
                >
                  <div className="rounded-[var(--radius-md)] border border-line bg-paper p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-faint">
                          Period {p.periodNumber} · {p.startTime}–{p.endTime}
                        </p>
                        <p className="mt-0.5 text-sm text-ink-soft">{teacher}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {statusMeta ? (
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                              statusMeta.badgeClass,
                            )}
                          >
                            {statusMeta.label}
                          </span>
                        ) : (
                          <span className="rounded-full bg-page px-2.5 py-0.5 text-xs text-ink-faint">
                            Unmarked
                          </span>
                        )}
                        {currentStatus && !future && !classesOver && (
                          <button
                            type="button"
                            onClick={() => void clearMark(p.id)}
                            disabled={mut.clearAttendance.isPending}
                            className="min-h-9 rounded px-2 text-xs text-ink-faint hover:bg-page hover:text-ink hover:underline"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    {future ? (
                      <p className="mt-2 text-xs text-ink-faint">
                        Upcoming — can be marked on the day
                      </p>
                    ) : (
                      <div className="mt-3">
                        <MarkPad
                          value={currentStatus}
                          onChange={(s) => void mark(p.id, s)}
                          disabled={classesOver || mut.markAttendance.isPending}
                        />
                      </div>
                    )}
                  </div>
                </SwipeRow>
              );
            })}

            {archivedDayMarks.map(({ entry, period, routine }) => {
              const meta = STATUS_META[entry.status];
              const teacher =
                period?.teacherName || subjectTeacherLabel(subject, []);
              return (
                <div
                  key={entry.id}
                  className="flex items-start justify-between gap-3 rounded-[var(--radius-md)] border border-line bg-paper/40 p-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-faint">
                      {period
                        ? `Period ${period.periodNumber} · ${period.startTime}–${period.endTime}`
                        : "Recorded class"}
                      {routine ? ` · ${routine.semesterName}` : ""}
                    </p>
                    <p className="mt-0.5 text-sm text-ink-soft">{teacher}</p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      meta.badgeClass,
                    )}
                  >
                    {meta.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
