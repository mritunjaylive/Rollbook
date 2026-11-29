import { createFileRoute } from "@tanstack/react-router";
import {
  addDays,
  eachDayOfInterval,
  format,
  isAfter,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { MarkPad } from "@/components/mark-pad";
import { SwipeRow } from "@/components/swipe-row";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { findUnmarkedPastDays } from "@/lib/rollbook/catch-up";
import { weekdayName } from "@/lib/rollbook/days";
import { subjectTeacherLabel, summarizeAttendanceByDate } from "@/lib/rollbook/derive";
import { selectActive, useRollbookMutations, useSnapshot } from "@/lib/rollbook/queries";
import type { AttendanceStatus } from "@/lib/rollbook/types";
import { useMonthCursor } from "@/lib/use-client-date";
import { undoToast } from "@/lib/use-undo-toast";
import { cn, localISODate, parseISODate } from "@/lib/utils";

export const Route = createFileRoute("/calendar")({ component: CalendarPage });

const LOCK_TAN = Math.tan((30 * Math.PI) / 180);

const STATUS_META: Record<AttendanceStatus, { label: string; badgeClass: string }> = {
  present: { label: "Present", badgeClass: "bg-safe/15 text-safe" },
  absent: { label: "Absent", badgeClass: "bg-warn/15 text-warn" },
  holiday: { label: "Holiday", badgeClass: "bg-line text-ink-soft" },
  cancelled: { label: "Not held", badgeClass: "bg-line text-ink-faint" },
};

function CalendarPage() {
  const snap = useSnapshot();
  const snapshot = snap.data;
  const active = selectActive(snapshot);
  const { today, iso, date, prevMonth, nextMonth, selectDay } = useMonthCursor();
  const mut = useRollbookMutations();
  const [focus, setFocus] = useState<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const param = new URLSearchParams(window.location.search).get("date");
    if (param && /^\d{4}-\d{2}-\d{2}$/.test(param)) {
      selectDay(param);
      setFocus(param);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = focus ?? iso ?? today;

  const gridSwipeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    mode: "pending" | "horizontal" | "vertical";
  } | null>(null);

  const days = useMemo(() => {
    if (!date) return [];
    const start = startOfWeek(startOfMonth(date), { weekStartsOn: 1 });
    const end = addDays(start, 41);
    return eachDayOfInterval({ start, end });
  }, [date]);

  const summaryByDate = useMemo(
    () => summarizeAttendanceByDate(active.termAttendance),
    [active.termAttendance],
  );

  const activePeriodIds = useMemo(
    () => new Set(active.periods.map((p) => p.id)),
    [active.periods],
  );

  const periodsCountByWeekday = useMemo(() => {
    const map = new Map<number, number>();
    for (const p of active.periods) {
      map.set(p.dayOfWeek, (map.get(p.dayOfWeek) ?? 0) + 1);
    }
    return map;
  }, [active.periods]);

  const markedCountByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of active.termAttendance) {
      const key = a.date.slice(0, 10);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [active.termAttendance]);

  if (!selected || !today) {
    return (
      <AppShell>
        <div className="flex items-center justify-between">
          <Skeleton className="h-9 w-44" />
          <div className="flex gap-2">
            <Skeleton className="size-11 rounded-[var(--radius-sm)]" />
            <Skeleton className="size-11 rounded-[var(--radius-sm)]" />
          </div>
        </div>
        <div className="mt-5 grid grid-cols-7 gap-1">
          {Array.from({ length: 35 }).map((_, i) => (
            <Skeleton key={i} className="h-11 rounded-[var(--radius-sm)]" />
          ))}
        </div>
      </AppShell>
    );
  }

  const selectedIso = selected;
  const todayIso = today;
  const selectedDate = parseISODate(selectedIso);
  const jsDay = selectedDate.getDay();
  const periods =
    jsDay === 0
      ? []
      : active.periods
          .filter((p) => p.dayOfWeek === jsDay)
          .sort((a, b) => a.periodNumber - b.periodNumber);
  const marks = new Map(
    active.attendance
      .filter((a) => a.date.slice(0, 10) === selectedIso)
      .map((a) => [a.periodId, a.status]),
  );

  const archivedDayMarks = active.termAttendance
    .filter((a) => a.date.slice(0, 10) === selectedIso && !activePeriodIds.has(a.periodId))
    .map((a) => {
      const period = active.termPeriods.find((p) => p.id === a.periodId);
      const subject = period
        ? active.termSubjects.find((s) => s.id === period.subjectId)
        : undefined;
      const routine = period
        ? active.routines.find((r) => r.id === period.semesterId)
        : undefined;
      return { entry: a, period, subject, routine };
    })
    .sort((a, b) => (a.period?.periodNumber ?? 0) - (b.period?.periodNumber ?? 0));

  const daySummary = summaryByDate.get(selectedIso);
  const summaryParts: string[] = [];
  if (daySummary) {
    if (daySummary.present > 0) summaryParts.push(`${daySummary.present} present`);
    if (daySummary.absent > 0) summaryParts.push(`${daySummary.absent} absent`);
    if (daySummary.holiday > 0) summaryParts.push(`${daySummary.holiday} holiday`);
    if (daySummary.cancelled > 0) summaryParts.push(`${daySummary.cancelled} not held`);
  }

  const future = isAfter(parseISODate(selectedIso), parseISODate(todayIso));
  const monthStart = date ? startOfMonth(date) : parseISODate(selectedIso);
  const inMonth = (d: Date) => d.getMonth() === monthStart.getMonth();
  const classesOver = Boolean(active.term?.classesOver ?? active.semester?.classesOver);
  const beforeRoutineStart = Boolean(
    active.semester?.startDate && selectedIso < active.semester.startDate,
  );
  const isArchivedRoutineDay =
    beforeRoutineStart || (archivedDayMarks.length > 0 && marks.size === 0);
  const showActivePeriods = !isArchivedRoutineDay || marks.size > 0;
  const canMarkOnDay = !future && !classesOver && !isArchivedRoutineDay;
  const holidays = snapshot?.holidays ?? [];
  const matchingHoliday = holidays.find(
    (h) => h.startDate <= selectedIso && selectedIso <= h.endDate,
  );
  const unmarkedDays = findUnmarkedPastDays({
    todayIso,
    startDate: active.semester?.startDate,
    periods: active.periods,
    attendance: active.attendance,
    holidays,
    classesOver,
  });

  async function mark(periodId: string, status: AttendanceStatus) {
    if (classesOver) {
      toast.error("Classes are over for this semester. Attendance marking is closed.");
      return;
    }
    const prevStatus = marks.get(periodId) ?? null;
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

  async function markDayHoliday() {
    if (!canMarkOnDay || periods.length === 0) return;
    const prevSnapshot = periods.map((p) => ({
      periodId: p.id,
      prevStatus: marks.get(p.id) ?? null,
    }));
    try {
      await mut.markDayStatus.mutateAsync({
        date: selectedIso,
        status: "holiday",
        periodIds: periods.map((p) => p.id),
      });
      undoToast("Day marked as holiday.", async () => {
        for (const m of prevSnapshot) {
          if (!m.prevStatus) {
            await mut.clearAttendance.mutateAsync({ periodId: m.periodId, date: selectedIso });
          } else {
            await mut.markAttendance.mutateAsync({
              periodId: m.periodId,
              date: selectedIso,
              status: m.prevStatus,
            });
          }
        }
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark holiday.");
    }
  }

  async function clearMark(periodId: string) {
    try {
      await mut.clearAttendance.mutateAsync({ periodId, date: selectedIso });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear mark.");
    }
  }

  const dayDetailsContent = (
    <>
      {classesOver && (
        <p className="mb-3 rounded-[var(--radius-md)] bg-warn-soft px-3 py-2 text-sm text-warn">
          Classes are over for this semester. Attendance marking is closed.
        </p>
      )}
      {matchingHoliday && (
        <p className="mb-3 rounded-[var(--radius-md)] bg-line/50 px-3 py-2 text-xs font-medium text-ink-soft">
          Holiday: {matchingHoliday.name}
        </p>
      )}

      {jsDay === 0 && archivedDayMarks.length === 0 ? (
        <p className="text-sm text-ink-soft">Sunday — no routine.</p>
      ) : (!showActivePeriods || periods.length === 0) && archivedDayMarks.length === 0 ? (
        <p className="text-sm text-ink-soft">
          {beforeRoutineStart && active.semester?.startDate
            ? `No attendance recorded. Current routine starts on ${active.semester.startDate}.`
            : `No periods on ${weekdayName(jsDay)}.`}
        </p>
      ) : (
        <div className="space-y-4">
          {showActivePeriods && periods.length > 0 && (
            <ul className="space-y-3">
              {periods.map((p) => {
                const subject = active.subjects.find((s) => s.id === p.subjectId);
                const teacher =
                  p.teacherName || (subject ? subjectTeacherLabel(subject, []) : "No teacher set");
                const currentStatus = marks.get(p.id) ?? null;
                const statusMeta = currentStatus ? STATUS_META[currentStatus] : null;
                const canEdit = canMarkOnDay && !subject?.closed;
                return (
                  <li key={p.id}>
                    <SwipeRow
                      disabled={!canEdit || mut.markAttendance.isPending}
                      onSwipePresent={() => void mark(p.id, "present")}
                      onSwipeAbsent={() => void mark(p.id, "absent")}
                    >
                      <Card>
                        <div className="mb-2 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                              Period {p.periodNumber} · {p.startTime}–{p.endTime}
                            </p>
                            <p className="font-medium text-ink">{subject?.name ?? "Subject"}</p>
                            <p className="text-sm text-ink-soft">{teacher}</p>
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
                              <span className="rounded-full bg-paper px-2.5 py-0.5 text-xs text-ink-faint">
                                Unmarked
                              </span>
                            )}
                            {currentStatus && canEdit && (
                              <button
                                type="button"
                                onClick={() => void clearMark(p.id)}
                                disabled={mut.clearAttendance.isPending}
                                className="min-h-9 rounded px-2 text-xs text-ink-faint hover:bg-paper hover:text-ink hover:underline"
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
                        ) : canMarkOnDay ? (
                          <div className="mt-3">
                            <MarkPad
                              value={currentStatus}
                              onChange={(s) => void mark(p.id, s)}
                              disabled={Boolean(subject?.closed) || mut.markAttendance.isPending}
                            />
                          </div>
                        ) : null}
                      </Card>
                    </SwipeRow>
                  </li>
                );
              })}
            </ul>
          )}

          {archivedDayMarks.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                Recorded on archived routine
              </p>
              <ul className="space-y-2">
                {archivedDayMarks.map(({ entry, period, subject, routine }) => {
                  const meta = STATUS_META[entry.status];
                  const teacher =
                    period?.teacherName ||
                    (subject ? subjectTeacherLabel(subject, []) : "No teacher set");
                  return (
                    <li key={entry.id}>
                      <Card className="flex items-start justify-between gap-3 p-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                            {period
                              ? `Period ${period.periodNumber} · ${period.startTime}–${period.endTime}`
                              : "Recorded class"}
                            {routine ? ` · ${routine.semesterName}` : ""}
                          </p>
                          <p className="font-medium text-ink">
                            {subject?.name ?? "Subject"}
                          </p>
                          <p className="text-xs text-ink-soft">{teacher}</p>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                            meta.badgeClass,
                          )}
                        >
                          {meta.label}
                        </span>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </>
  );

  const monthKey = date ? format(date, "yyyy-MM") : "calendar";

  return (
    <AppShell>
      <div className="flex items-center justify-between">
        <h1 key={monthKey} className="animate-rollbook-fade font-display text-3xl font-semibold">
          {date ? format(date, "MMMM yyyy") : "Calendar"}
        </h1>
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
            className="grid size-11 place-items-center rounded-[var(--radius-sm)] hover:bg-line/50"
            onClick={prevMonth}
          >
            <ChevronLeft className="size-5" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            className="grid size-11 place-items-center rounded-[var(--radius-sm)] hover:bg-line/50"
            onClick={nextMonth}
          >
            <ChevronRight className="size-5" />
          </button>
        </div>
      </div>

      <div
        style={{ touchAction: "pan-y" }}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === "mouse") return;
          gridSwipeRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            startTime: performance.now(),
            mode: "pending",
          };
        }}
        onPointerMove={(e) => {
          const g = gridSwipeRef.current;
          if (!g || g.pointerId !== e.pointerId || g.mode !== "pending") return;
          const absX = Math.abs(e.clientX - g.startX);
          const absY = Math.abs(e.clientY - g.startY);
          if (absX < 10 && absY < 10) return;
          g.mode = absX > absY && absY / Math.max(1, absX) < LOCK_TAN ? "horizontal" : "vertical";
        }}
        onPointerUp={(e) => {
          const g = gridSwipeRef.current;
          gridSwipeRef.current = null;
          if (!g || g.pointerId !== e.pointerId || g.mode !== "horizontal") return;
          const dx = e.clientX - g.startX;
          const dt = Math.max(1, performance.now() - g.startTime);
          if (Math.abs(dx) >= 56 || Math.abs(dx) / dt >= 0.45) {
            if (dx < 0) nextMonth();
            else prevMonth();
          }
        }}
        onPointerCancel={() => {
          gridSwipeRef.current = null;
        }}
      >
        <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-faint">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="py-1">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {days.map((d) => {
            const key = localISODate(d);
            const on = key === selectedIso;
            const isToday = key === todayIso;
            const dayInfo = summaryByDate.get(key);
            const isHoliday = holidays.some((h) => h.startDate <= key && key <= h.endDate);
            const dow = d.getDay();
            const scheduledOnDay = dow !== 0 ? (periodsCountByWeekday.get(dow) ?? 0) : 0;
            const afterRoutineStart = !active.semester?.startDate || key >= active.semester.startDate;
            const hasUnmarkedPast =
              key < todayIso &&
              afterRoutineStart &&
              !classesOver &&
              !isHoliday &&
              scheduledOnDay > 0 &&
              (markedCountByDate.get(key) ?? 0) < scheduledOnDay;

            const tipParts: string[] = [];
            if (dayInfo?.present) tipParts.push(`${dayInfo.present} present`);
            if (dayInfo?.absent) tipParts.push(`${dayInfo.absent} absent`);
            if (dayInfo?.holiday) tipParts.push(`${dayInfo.holiday} holiday`);
            if (dayInfo?.cancelled) tipParts.push(`${dayInfo.cancelled} not held`);
            if (hasUnmarkedPast) tipParts.push("unmarked classes");

            return (
              <button
                key={key}
                type="button"
                title={tipParts.join(", ") || undefined}
                aria-label={`${format(d, "EEEE d MMM yyyy")}${tipParts.length ? `, ${tipParts.join(", ")}` : ""}`}
                onClick={() => {
                  selectDay(key);
                  setFocus(key);
                  if (typeof window !== "undefined" && window.innerWidth < 768) {
                    setMobileSheetOpen(true);
                  }
                }}
                className={cn(
                  "flex min-h-11 flex-col items-center justify-center rounded-[var(--radius-sm)] text-sm tabular-nums transition-colors",
                  !inMonth(d) && "text-ink-faint/50",
                  on && "ring-2 ring-accent ring-inset bg-accent/10 font-semibold text-ink",
                  !on && "hover:bg-line/70",
                )}
              >
                <span
                  className={cn(
                    "grid size-7 place-items-center rounded-full",
                    isToday && "bg-accent font-semibold text-accent-fg",
                  )}
                >
                  {d.getDate()}
                </span>
                <span className="mt-0.5 flex h-1.5 items-center gap-0.5">
                  {dayInfo?.present ? (
                    <span className="size-1.5 rounded-full bg-safe" />
                  ) : null}
                  {dayInfo?.absent ? (
                    <span className="size-1.5 rounded-full bg-warn" />
                  ) : null}
                  {dayInfo &&
                    dayInfo.present === 0 &&
                    dayInfo.absent === 0 &&
                    (dayInfo.holiday > 0 || dayInfo.cancelled > 0) && (
                      <span className="size-1.5 rounded-full bg-ink-faint" />
                    )}
                  {!dayInfo && isHoliday && (
                    <span className="size-1.5 rounded-full bg-ink-faint/70" />
                  )}
                  {hasUnmarkedPast && (
                    <span className="size-1.5 rounded-full border-[1.5px] border-amber bg-transparent" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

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
          <span className="size-2 rounded-full border-[1.5px] border-amber bg-transparent" />
          Unmarked past
        </span>
      </div>

      {unmarkedDays.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-line bg-page px-3 py-2 text-xs">
          <span className="text-ink-soft">
            {unmarkedDays.length}{" "}
            {unmarkedDays.length === 1 ? "past day has" : "past days have"} unmarked classes
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const target = unmarkedDays[0].date;
              selectDay(target);
              setFocus(target);
              if (typeof window !== "undefined" && window.innerWidth < 768) {
                setMobileSheetOpen(true);
              }
            }}
          >
            Jump to {unmarkedDays[0].date}
          </Button>
        </div>
      )}

      {/* Desktop inline day panel */}
      <section className="mt-6 hidden md:block">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-semibold">
              {format(selectedDate, "EEEE d MMM")}
            </h2>
            {summaryParts.length > 0 ? (
              <p className="mt-0.5 text-xs font-medium text-ink-soft">
                {summaryParts.join(" · ")}
              </p>
            ) : showActivePeriods && periods.length > 0 && canMarkOnDay ? (
              <p className="mt-0.5 text-xs text-ink-faint">
                {periods.length} {periods.length === 1 ? "class" : "classes"} · nothing marked yet
              </p>
            ) : null}
          </div>
          {showActivePeriods && periods.length > 0 && canMarkOnDay ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={mut.markDayStatus.isPending}
              onClick={() => void markDayHoliday()}
            >
              Day holiday
            </Button>
          ) : null}
        </div>
        {dayDetailsContent}
      </section>

      {/* Mobile tap prompt + BottomSheet */}
      <div className="mt-5 md:hidden">
        <Card className="flex items-center justify-between gap-3 p-3.5">
          <div className="min-w-0">
            <p className="font-medium">{format(selectedDate, "EEEE d MMM")}</p>
            <p className="truncate text-xs text-ink-soft">
              {summaryParts.length > 0
                ? summaryParts.join(" · ")
                : showActivePeriods && periods.length > 0
                  ? `${periods.length} ${periods.length === 1 ? "class" : "classes"}`
                  : "No classes scheduled"}
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setMobileSheetOpen(true)}>
            View &amp; mark
          </Button>
        </Card>
      </div>

      <BottomSheet
        open={mobileSheetOpen}
        onOpenChange={setMobileSheetOpen}
        title={format(selectedDate, "EEEE d MMM")}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-ink-soft">
            {summaryParts.length > 0
              ? summaryParts.join(" · ")
              : showActivePeriods && periods.length > 0 && canMarkOnDay
                ? `${periods.length} ${periods.length === 1 ? "class" : "classes"} · nothing marked yet`
                : "Details"}
          </p>
          {showActivePeriods && periods.length > 0 && canMarkOnDay ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={mut.markDayStatus.isPending}
              onClick={() => void markDayHoliday()}
            >
              Day holiday
            </Button>
          ) : null}
        </div>
        {dayDetailsContent}
      </BottomSheet>
    </AppShell>
  );
}
