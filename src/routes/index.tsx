import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertCircle,
  BookOpen,
  CalendarCheck,
  CalendarRange,
  Check,
  CheckCircle2,
  Circle,
  ClipboardList,
  Clock,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { MarkPad } from "@/components/mark-pad";
import { PercentRing } from "@/components/percent-ring";
import { ProfileAvatar } from "@/components/profile-avatar";
import { StatsLine } from "@/components/stats-line";
import { SwipeRow } from "@/components/swipe-row";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { isCompactTodayEnabled, setCompactTodayEnabled } from "@/lib/density-pref";
import { findUnmarkedPastDays } from "@/lib/rollbook/catch-up";
import { weekdayName } from "@/lib/rollbook/days";
import {
  groupSubjectsByOrigin,
  statsForSubject,
  statsForSubjectGroup,
  statsForTerm,
  subjectTeacherLabel,
} from "@/lib/rollbook/derive";
import { formatNextClassStatus, nextClass } from "@/lib/rollbook/next-class";
import { selectActive, useRollbookMutations, useSnapshot } from "@/lib/rollbook/queries";
import { isActualAttendanceSafe, projectedCredit } from "@/lib/rollbook/stats";
import { subjectColorIndex, subjectColorVar } from "@/lib/rollbook/subject-color";
import type {
  AttendanceStats,
  AttendanceStatus,
  Period,
  Snapshot,
  Subject,
} from "@/lib/rollbook/types";
import { useClientDate } from "@/lib/use-client-date";
import { getAvatarUrl } from "@/lib/use-profile-avatar";
import { undoToast } from "@/lib/use-undo-toast";
import { cn, parseISODate } from "@/lib/utils";

const SWIPE_TIP_KEY = "rollbook-swipe-tip-dismissed";
const ONBOARDING_KEY = "rollbook-onboarding-dismissed";

export const Route = createFileRoute("/")({ component: TodayPage });

function readFlag(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // ignore storage errors
  }
}

function useMinuteTicker(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;

    function start() {
      if (timer) return;
      timer = setInterval(() => {
        if (document.visibilityState === "visible") {
          setNow(new Date());
        }
      }, intervalMs);
    }

    function stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }

    function onVisibility() {
      if (document.visibilityState === "visible") {
        setNow(new Date());
        start();
      } else {
        stop();
      }
    }

    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs]);

  return now;
}

function NextClassCard({
  snapshot,
  periods,
  subjectMap,
  groupForSubject,
  threshold,
}: {
  snapshot: Snapshot;
  periods: Period[];
  subjectMap: Map<string, Subject>;
  groupForSubject: Map<string, Subject[]>;
  threshold: number;
}) {
  const now = useMinuteTicker(30_000);
  const upcoming = nextClass(periods, now);
  const upcomingSubject = upcoming ? subjectMap.get(upcoming.period.subjectId) : undefined;
  if (!upcoming || !upcomingSubject) return null;

  const upcomingGroup = groupForSubject.get(upcomingSubject.id);
  const upcomingStats = upcomingGroup
    ? statsForSubjectGroup(snapshot, upcomingGroup, threshold)
    : statsForSubject(snapshot, upcomingSubject.id, threshold);

  return (
    <Card className="mt-6 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
            <Clock className="size-3.5 text-accent" aria-hidden />
            <span>Next class</span>
            <span>·</span>
            <span className="text-accent">{formatNextClassStatus(upcoming)}</span>
          </p>
          <div className="mt-1 flex items-center gap-2">
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full"
              style={{
                backgroundColor: subjectColorVar(subjectColorIndex(upcomingSubject)),
              }}
            />
            <Link
              to="/subjects/$subjectId"
              params={{ subjectId: upcomingSubject.id }}
              className="truncate font-display text-lg font-semibold hover:underline"
            >
              {upcomingSubject.name}
            </Link>
          </div>
          <p className="mt-0.5 text-xs text-ink-soft">
            {upcoming.period.startTime}–{upcoming.period.endTime} ·{" "}
            {upcoming.period.teacherName || subjectTeacherLabel(upcomingSubject, [])}
          </p>
        </div>
        {upcomingStats && upcomingStats.hosted > 0 && (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
              isActualAttendanceSafe(upcomingStats, threshold)
                ? "bg-safe-soft text-safe"
                : "bg-warn-soft text-warn",
            )}
          >
            {upcomingStats.creditNeeded === 0 && isActualAttendanceSafe(upcomingStats, threshold) ? (
              <>
                <Check className="size-3" aria-hidden />
                Safe
              </>
            ) : upcomingStats.creditNeeded > 0 ? (
              <>Short by {upcomingStats.creditNeeded}</>
            ) : (
              <>
                Below {threshold}%
              </>
            )}
          </span>
        )}
      </div>
    </Card>
  );
}

function TodayPage() {
  const snapQ = useSnapshot();
  const snapshot = snapQ.data;
  const today = useClientDate();
  const mut = useRollbookMutations();
  const { user } = useCurrentUserState();

  // Avatar URL — /api/avatar?v=<version>, browser caches it
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [tipDismissed, setTipDismissed] = useState(() => readFlag(SWIPE_TIP_KEY));
  const [checklistDismissed, setChecklistDismissed] = useState(() =>
    readFlag(ONBOARDING_KEY),
  );
  const [compactToday, setCompactToday] = useState(() => isCompactTodayEnabled());

  useEffect(() => {
    setAvatarUrl(user?.id ? getAvatarUrl(user.id) : null);
  }, [user?.id]);
  useEffect(() => {
    function onUpdate() {
      setAvatarUrl(user?.id ? getAvatarUrl(user.id) : null);
    }
    window.addEventListener("rollbook:avatar-updated", onUpdate);
    return () => window.removeEventListener("rollbook:avatar-updated", onUpdate);
  }, [user?.id]);

  const active = selectActive(snapshot);
  const threshold = snapshot?.profile?.thresholdPercent ?? 75;
  const overall =
    snapshot && (active.term || active.semester)
      ? statsForTerm(snapshot, active.term?.id ?? active.semester?.termId, threshold)
      : null;
  const classesOver = Boolean(active.term?.classesOver ?? active.semester?.classesOver);
  const jsDay = today ? parseISODate(today).getDay() : null;
  const periodsToday = (
    jsDay && jsDay !== 0
      ? active.periods.filter((p) => p.dayOfWeek === jsDay)
      : []
  ).sort(
    (a, b) => a.periodNumber - b.periodNumber || a.startTime.localeCompare(b.startTime),
  );

  const subjectGroups = snapshot
    ? Array.from(groupSubjectsByOrigin(snapshot).values())
    : [];
  const groupForSubject = new Map<string, Subject[]>();
  for (const g of subjectGroups) {
    for (const s of g) {
      groupForSubject.set(s.id, g);
    }
  }

  const unmarkedDays = useMemo(() => {
    if (!snapshot || !today) return [];
    return findUnmarkedPastDays({
      todayIso: today,
      startDate: active.semester?.startDate,
      periods: active.periods,
      attendance: active.attendance,
      holidays: snapshot.holidays ?? [],
      classesOver,
    });
  }, [
    snapshot,
    today,
    active.semester?.startDate,
    active.periods,
    active.attendance,
    classesOver,
  ]);

  if (!snapshot || !today) {
    return (
      <AppShell>
        <section className="grid gap-4 md:grid-cols-[auto_1fr] md:items-center">
          <Skeleton className="size-36 rounded-full" />
          <div className="space-y-3">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3 w-36" />
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-2 w-full rounded-full" />
          </div>
        </section>
        <div className="mt-8 space-y-3">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-36 rounded-[var(--radius-xl)]" />
          <Skeleton className="h-36 rounded-[var(--radius-xl)]" />
          <Skeleton className="h-36 rounded-[var(--radius-xl)]" />
        </div>
      </AppShell>
    );
  }

  const todayIso = today;
  const subjectMap = new Map(active.subjects.map((s) => [s.id, s]));
  const markByPeriod = new Map(
    active.attendance
      .filter((a) => a.date === todayIso)
      .map((a) => [a.periodId, a.status]),
  );

  const markedCount = periodsToday.filter((p) => markByPeriod.has(p.id)).length;
  const unmarkedPeriodIds = periodsToday
    .filter((p) => !markByPeriod.has(p.id))
    .map((p) => p.id);

  const totalUnmarkedClasses = unmarkedDays.reduce((s, d) => s + d.unmarkedCount, 0);
  const pendingSubmissions = (snapshot.submissions ?? []).filter(
    (s) => s.status === "pending",
  );
  const firstPendingSubjectId = pendingSubmissions[0]?.subjectId ?? null;

  async function mark(periodId: string, status: AttendanceStatus) {
    if (classesOver) {
      toast.error("Classes are over for this semester. Attendance marking is closed.");
      return;
    }
    const previousStatus = markByPeriod.get(periodId) ?? null;
    try {
      await mut.markAttendance.mutateAsync({ periodId, date: todayIso, status });
      const label =
        status === "present"
          ? "Marked present"
          : status === "absent"
            ? "Marked absent"
            : status === "holiday"
              ? "Marked holiday"
              : "Marked not held";
      undoToast(`${label}.`, async () => {
        if (previousStatus) {
          await mut.markAttendance.mutateAsync({
            periodId,
            date: todayIso,
            status: previousStatus,
          });
        } else {
          await mut.clearAttendance.mutateAsync({ periodId, date: todayIso });
        }
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark class.");
    }
  }

  async function markAllPresent() {
    if (classesOver || unmarkedPeriodIds.length === 0) return;
    const targets = [...unmarkedPeriodIds];
    try {
      await mut.markDayStatus.mutateAsync({
        date: todayIso,
        status: "present",
        periodIds: targets,
      });
      undoToast(
        `Marked ${targets.length} unmarked ${targets.length === 1 ? "class" : "classes"} present.`,
        async () => {
          for (const pid of targets) {
            await mut.clearAttendance.mutateAsync({ periodId: pid, date: todayIso });
          }
        },
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark all present.");
    }
  }

  async function markHoliday() {
    if (classesOver || periodsToday.length === 0) return;
    const snapshotMarks = periodsToday.map((p) => ({
      periodId: p.id,
      prevStatus: markByPeriod.get(p.id) ?? null,
    }));
    try {
      await mut.markDayStatus.mutateAsync({
        date: todayIso,
        status: "holiday",
        periodIds: periodsToday.map((p) => p.id),
      });
      undoToast("Day marked as holiday.", async () => {
        const toClear = snapshotMarks.filter((m) => m.prevStatus === null);
        const byPrev = new Map<AttendanceStatus, string[]>();
        for (const m of snapshotMarks) {
          if (m.prevStatus) {
            const list = byPrev.get(m.prevStatus) ?? [];
            list.push(m.periodId);
            byPrev.set(m.prevStatus, list);
          }
        }
        for (const m of toClear) {
          await mut.clearAttendance.mutateAsync({
            periodId: m.periodId,
            date: todayIso,
          });
        }
        for (const [prevStatus, periodIds] of byPrev.entries()) {
          await mut.markDayStatus.mutateAsync({
            date: todayIso,
            status: prevStatus,
            periodIds,
          });
        }
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark holiday.");
    }
  }

  const closedBanner =
    (active.term || active.semester) &&
    (classesOver || active.subjects.some((s) => s.closed)) &&
    overall &&
    overall.creditNeeded > 0;

  return (
    <AppShell>
      {!checklistDismissed && (
        <OnboardingChecklist
          snapshot={snapshot}
          onDismiss={() => {
            writeFlag(ONBOARDING_KEY);
            setChecklistDismissed(true);
          }}
        />
      )}

      <section className="grid gap-4 md:grid-cols-[auto_1fr] md:items-center">
        <PercentRing
          value={overall?.rawPercent ?? null}
          safe={!overall || overall.hosted === 0 || isActualAttendanceSafe(overall, threshold)}
          label="Overall"
        />
        <div>
          {/* Student identity row */}
          {snapshot.profile && (
            <div className="mb-3 flex items-center gap-3">
              <ProfileAvatar
                src={avatarUrl}
                name={snapshot.profile.studentName}
                size={52}
              />
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink">
                  {snapshot.profile.studentName}
                </p>
                <p className="truncate text-xs text-ink-faint">
                  {snapshot.profile.studentId} · {snapshot.profile.collegeName}
                </p>
              </div>
            </div>
          )}
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-ink-faint">
            {jsDay === 0 ? "Sunday" : weekdayName(jsDay ?? 0)} · {todayIso}
          </p>
          {overall ? (
            <div className="mt-2">
              <StatsLine stats={overall} threshold={threshold} />
            </div>
          ) : (
            <p className="mt-2 text-ink-soft">Create a semester to start counting.</p>
          )}
          {closedBanner ? (
            <p className="mt-3 rounded-[var(--radius-md)] bg-warn-soft px-3 py-2 text-sm text-warn">
              Classes have stopped for at least one paper, and credit is still open. Add
              teacher credit on that subject.
            </p>
          ) : null}
        </div>
      </section>

      {/* ── Next class card ── */}
      {!classesOver && (
        <NextClassCard
          snapshot={snapshot}
          periods={active.periods}
          subjectMap={subjectMap}
          groupForSubject={groupForSubject}
          threshold={threshold}
        />
      )}

      {/* ── Catch-up & pending coursework nudges ── */}
      {(unmarkedDays.length > 0 || pendingSubmissions.length > 0) && (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {unmarkedDays.length > 0 && (
            <Card className="flex flex-1 items-center justify-between gap-3 p-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <AlertCircle className="size-4 shrink-0 text-amber" aria-hidden />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink">
                    {totalUnmarkedClasses} unmarked{" "}
                    {totalUnmarkedClasses === 1 ? "class" : "classes"} in{" "}
                    {unmarkedDays.length}{" "}
                    {unmarkedDays.length === 1 ? "past day" : "past days"}
                  </p>
                  <p className="truncate text-xs text-ink-faint">
                    Latest: {weekdayName(unmarkedDays[0].dayOfWeek, "short")} {unmarkedDays[0].date}
                  </p>
                </div>
              </div>
              <Link to="/calendar" search={{ date: unmarkedDays[0].date } as never}>
                <Button size="sm" variant="secondary">
                  Review
                </Button>
              </Link>
            </Card>
          )}

          {pendingSubmissions.length > 0 && firstPendingSubjectId && (
            <Card className="flex flex-1 items-center justify-between gap-3 p-3.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <ClipboardList className="size-4 shrink-0 text-accent" aria-hidden />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink">
                    {pendingSubmissions.length} pending coursework{" "}
                    {pendingSubmissions.length === 1 ? "item" : "items"}
                  </p>
                  <p className="truncate text-xs text-ink-faint">
                    {pendingSubmissions[0].topic}
                    {pendingSubmissions[0].dueOn ? ` · due ${pendingSubmissions[0].dueOn}` : ""}
                  </p>
                </div>
              </div>
              <Link
                to="/subjects/$subjectId"
                params={{ subjectId: firstPendingSubjectId }}
              >
                <Button size="sm" variant="secondary">
                  Open
                </Button>
              </Link>
            </Card>
          )}
        </div>
      )}

      <section id="today-classes" className="mt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-semibold">Today’s classes</h2>
          {periodsToday.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const next = !compactToday;
                  setCompactToday(next);
                  setCompactTodayEnabled(next);
                }}
                aria-pressed={compactToday}
                className="min-h-9 rounded-[var(--radius-sm)] border border-line bg-page px-2.5 text-xs font-medium text-ink-soft hover:border-line-strong"
              >
                {compactToday ? "Standard cards" : "Compact view"}
              </button>
              {!classesOver && unmarkedPeriodIds.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={mut.markDayStatus.isPending}
                  onClick={() => void markAllPresent()}
                >
                  <Check className="size-3.5" aria-hidden />
                  Mark all present
                </Button>
              )}
              {!classesOver && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={mut.markDayStatus.isPending}
                  onClick={() => void markHoliday()}
                >
                  Whole day holiday
                </Button>
              )}
            </div>
          ) : null}
        </div>

        {/* Progress line + segmented bar */}
        {periodsToday.length > 0 && (
          <div className="mb-3 space-y-1.5" aria-live="polite">
            <p className="text-xs font-medium text-ink-soft tabular-nums">
              {markedCount} of {periodsToday.length} marked
            </p>
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${periodsToday.length}, minmax(0, 1fr))` }}>
              {periodsToday.map((p) => {
                const status = markByPeriod.get(p.id);
                return (
                  <span
                    key={p.id}
                    aria-hidden
                    className={cn(
                      "h-2 rounded-full transition-colors",
                      status === "present"
                        ? "bg-safe"
                        : status === "absent"
                          ? "bg-warn"
                          : status === "holiday" || status === "cancelled"
                            ? "bg-ink-faint"
                            : "border border-line-strong bg-transparent",
                    )}
                  />
                );
              })}
            </div>
          </div>
        )}

        {!active.semester ? (
          <EmptyCard
            icon={Sparkles}
            title="No semester yet"
            body="Create your first course and semester to start tracking attendance."
            to="/setup"
            cta="Set up semester"
          />
        ) : jsDay === 0 ? (
          <EmptyCard
            icon={Sun}
            title="No routine on Sunday"
            body="Use the calendar if you need to review or catch up on an earlier day."
            to="/calendar"
            cta="Open calendar"
          />
        ) : periodsToday.length === 0 ? (
          <EmptyCard
            icon={CalendarRange}
            title="Nothing scheduled today"
            body="Add classes to today’s timetable or import your routine CSV."
            to="/timetable"
            cta="Open routine"
          />
        ) : (
          <ul className="space-y-3">
            {periodsToday.map((p, idx) => {
              const subj = subjectMap.get(p.subjectId);
              const sGroup = p.subjectId ? groupForSubject.get(p.subjectId) : null;
              const pStats = sGroup
                ? statsForSubjectGroup(snapshot, sGroup, threshold)
                : subj
                  ? statsForSubject(snapshot, p.subjectId, threshold)
                  : null;
              const disabled = mut.markAttendance.isPending || Boolean(subj?.closed) || classesOver;

              return (
                <li key={p.id}>
                  <SwipeRow
                    disabled={disabled}
                    onSwipePresent={() => void mark(p.id, "present")}
                    onSwipeAbsent={() => void mark(p.id, "absent")}
                  >
                    <PeriodCard
                      period={p}
                      subject={subj}
                      status={markByPeriod.get(p.id) ?? null}
                      onMark={(s) => void mark(p.id, s)}
                      busy={mut.markAttendance.isPending}
                      threshold={threshold}
                      stats={pStats}
                      classesOver={classesOver}
                      compact={compactToday}
                    />
                  </SwipeRow>
                  {idx === 0 && !tipDismissed && !disabled && (
                    <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-xs text-ink-faint">
                      <span>Tip: swipe right = present, left = absent</span>
                      <button
                        type="button"
                        aria-label="Dismiss swipe tip"
                        className="inline-flex min-h-8 items-center gap-1 rounded px-2 text-ink-soft hover:bg-line/50"
                        onClick={() => {
                          writeFlag(SWIPE_TIP_KEY);
                          setTipDismissed(true);
                        }}
                      >
                        <X className="size-3.5" />
                        Got it
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {active.subjects.length > 0 ? (
        <section className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold">Subjects</h2>
            <Link to="/subjects" className="text-sm font-medium text-accent">
              All
            </Link>
          </div>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {active.subjects.map((s) => {
              const sGroup = groupForSubject.get(s.id);
              const st = sGroup
                ? statsForSubjectGroup(snapshot, sGroup, threshold)
                : statsForSubject(snapshot, s.id, threshold);
              return (
                <li key={s.id} className="min-w-0">
                  <Link
                    to="/subjects/$subjectId"
                    params={{ subjectId: s.id }}
                    className="block min-w-0 rounded-[var(--radius-xl)]"
                  >
                    <Card className="min-w-0 overflow-hidden">
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              aria-hidden
                              className="size-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: subjectColorVar(subjectColorIndex(s)),
                              }}
                            />
                            <p className="truncate font-medium">{s.name}</p>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-ink-faint">
                            {[s.code, subjectTeacherLabel(s, active.periods)]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                        {st.hosted === 0 || isActualAttendanceSafe(st, threshold) ? (
                          <span className="rounded-[var(--radius-xs)] bg-safe-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-safe">
                            Safe
                          </span>
                        ) : (
                          <span className="rounded-[var(--radius-xs)] bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warn">
                            Unsafe
                          </span>
                        )}
                      </div>
                      <div className="mt-2">
                        <StatsLine stats={st} threshold={threshold} compact />
                      </div>
                    </Card>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </AppShell>
  );
}

function OnboardingChecklist({
  snapshot,
  onDismiss,
}: {
  snapshot: Snapshot;
  onDismiss: () => void;
}) {
  const active = selectActive(snapshot);
  const steps = [
    {
      label: "Add a semester",
      done: Boolean(active.semester),
      to: "/setup" as const,
      icon: Sparkles,
    },
    {
      label: "Add your subjects",
      done: snapshot.subjects.length > 0,
      to: "/subjects" as const,
      icon: BookOpen,
    },
    {
      label: "Add your routine",
      done: snapshot.periods.length > 0,
      to: "/timetable" as const,
      icon: CalendarRange,
    },
    {
      label: "Mark your first class",
      done: snapshot.attendance.length > 0,
      to: "/calendar" as const,
      icon: CalendarCheck,
    },
  ];

  const completed = steps.filter((s) => s.done).length;
  if (completed === steps.length) return null;

  return (
    <Card className="mb-6 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
            Getting started · {completed} of {steps.length}
          </p>
          <h2 className="mt-0.5 font-display text-lg font-semibold">
            Finish setting up your rollbook
          </h2>
        </div>
        <button
          type="button"
          aria-label="Dismiss checklist"
          onClick={onDismiss}
          className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-paper"
        >
          <X className="size-4" />
        </button>
      </div>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {steps.map((step) => (
          <li key={step.label}>
            <Link
              to={step.to}
              className={cn(
                "flex min-h-11 items-center gap-2.5 rounded-[var(--radius-md)] border px-3 py-2 text-sm transition-colors",
                step.done
                  ? "border-safe/30 bg-safe-soft/40 text-safe"
                  : "border-line bg-paper text-ink hover:border-line-strong",
              )}
            >
              {step.done ? (
                <CheckCircle2 className="size-4 shrink-0" aria-hidden />
              ) : (
                <Circle className="size-4 shrink-0 text-ink-faint" aria-hidden />
              )}
              <span className={step.done ? "line-through opacity-80" : "font-medium"}>
                {step.label}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function PeriodCard({
  period,
  subject,
  status,
  onMark,
  busy,
  threshold,
  stats,
  classesOver,
  compact,
}: {
  period: Period;
  subject?: Subject;
  status: AttendanceStatus | null;
  onMark: (s: AttendanceStatus) => void;
  busy?: boolean;
  threshold: number;
  stats: AttendanceStats | null;
  classesOver?: boolean;
  compact?: boolean;
}) {
  const nextPresent = stats ? projectedCredit(stats, "present", threshold) : null;
  const nextAbsent = stats ? projectedCredit(stats, "absent", threshold) : null;

  return (
    <Card className={compact ? "p-3" : undefined}>
      <div className={compact ? "mb-2" : "mb-3"}>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
          Period {period.periodNumber} · {period.startTime}–{period.endTime}
        </p>
        <div className="flex items-center gap-2">
          {subject && (
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-full"
              style={{
                backgroundColor: subjectColorVar(subjectColorIndex(subject)),
              }}
            />
          )}
          <h3 className={compact ? "font-display text-lg font-semibold" : "font-display text-xl font-semibold"}>
            {subject?.name ?? "Subject"}
          </h3>
        </div>
        {!compact && (
          <p className="text-sm text-ink-soft">
            {period.teacherName || (subject ? subjectTeacherLabel(subject, []) : "No teacher set")}
          </p>
        )}
      </div>
      <MarkPad
        value={status}
        onChange={onMark}
        disabled={busy || subject?.closed || classesOver}
        compact={compact}
      />
      {!compact && stats && stats.creditNeeded > 0 && nextPresent !== null && nextAbsent !== null ? (
        <p className="mt-2 text-xs text-ink-faint">
          Attend → credit {nextPresent} · Miss → credit {nextAbsent}
        </p>
      ) : null}
    </Card>
  );
}

function EmptyCard({
  icon: Icon,
  title,
  body,
  to,
  cta,
}: {
  icon: typeof CalendarRange;
  title: string;
  body: string;
  to: "/setup" | "/calendar" | "/timetable";
  cta: string;
}) {
  return (
    <Card className="p-5">
      <div className="mb-2 inline-flex size-10 items-center justify-center rounded-[var(--radius-md)] bg-paper text-accent">
        <Icon className="size-5" aria-hidden />
      </div>
      <h3 className="font-display text-xl font-semibold">{title}</h3>
      <p className="mt-1 text-sm text-ink-soft">{body}</p>
      <Link to={to} className="mt-4 inline-flex">
        <Button>{cta}</Button>
      </Link>
    </Card>
  );
}
