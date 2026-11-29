import { createFileRoute } from "@tanstack/react-router";
import {
  CalendarRange,
  Check,
  Download,
  Link as LinkIcon,
  Loader2,
  Pencil,
  Plus,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { createSharedRoutine } from "@/lib/rollbook/api";
import { AppShell } from "@/components/app-shell";
import { EditRoutineDialog } from "@/components/edit-routine-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { WEEKDAYS, weekdayName } from "@/lib/rollbook/days";
import {
  normalizeSubjectName,
  teacherNamesForSubject,
} from "@/lib/rollbook/derive";
import { parseTimeMinutes } from "@/lib/rollbook/next-class";
import { selectActive, useRollbookMutations, useSnapshot } from "@/lib/rollbook/queries";
import {
  ROUTINE_CSV_TEMPLATE,
  buildRoutineCsv,
  parseRoutineCsv,
  type RoutineCsvError,
  type RoutineCsvRow,
} from "@/lib/rollbook/routine-csv";
import { subjectColorIndex, subjectColorVar } from "@/lib/rollbook/subject-color";
import type { AttendanceEntry, Period, Subject } from "@/lib/rollbook/types";
import { undoToast } from "@/lib/use-undo-toast";
import { cn, localISODate } from "@/lib/utils";

export const Route = createFileRoute("/timetable")({ component: TimetablePage });

type PeriodEditing =
  | { mode: "edit"; period: Period }
  | {
      mode: "new";
      dayOfWeek: number;
      periodNumber: number;
      startTime?: string;
      endTime?: string;
    };

function computeCurrentSlot(periods: Period[]): {
  todayDow: number;
  currentPeriodId: string | null;
} {
  const now = new Date();
  const todayDow = now.getDay();
  if (todayDow < 1 || todayDow > 6) {
    return { todayDow, currentPeriodId: null };
  }
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const current = periods.find((p) => {
    if (p.dayOfWeek !== todayDow) return false;
    const start = parseTimeMinutes(p.startTime);
    const end = parseTimeMinutes(p.endTime);
    return start <= nowMins && nowMins < end;
  });
  return { todayDow, currentPeriodId: current?.id ?? null };
}

function useCurrentSlot(periods: Period[], intervalMs = 30_000) {
  const [slot, setSlot] = useState(() => computeCurrentSlot(periods));

  useEffect(() => {
    function sync() {
      const next = computeCurrentSlot(periods);
      setSlot((prev) =>
        prev.todayDow === next.todayDow && prev.currentPeriodId === next.currentPeriodId
          ? prev
          : next,
      );
    }

    sync();
    let timer: ReturnType<typeof setInterval> | null = null;
    function start() {
      if (timer) return;
      timer = setInterval(() => {
        if (document.visibilityState === "visible") sync();
      }, intervalMs);
    }
    function stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }
    function onVis() {
      if (document.visibilityState === "visible") {
        sync();
        start();
      } else {
        stop();
      }
    }
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [periods, intervalMs]);

  return slot;
}

function TimetablePage() {
  const snap = useSnapshot();
  const snapshot = snap.data;
  const active = selectActive(snapshot);
  const { todayDow, currentPeriodId } = useCurrentSlot(active.periods);
  const [day, setDay] = useState(() => {
    const js = new Date().getDay();
    return js >= 1 && js <= 6 ? js : 1;
  });
  const [editing, setEditing] = useState<PeriodEditing | null>(null);
  const [sharing, setSharing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editingRoutine, setEditingRoutine] = useState(false);
  const mut = useRollbookMutations();

  const byDay = useMemo(() => {
    const map = new Map<number, Period[]>();
    for (const p of active.periods) {
      const list = map.get(p.dayOfWeek) ?? [];
      list.push(p);
      map.set(p.dayOfWeek, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.periodNumber - b.periodNumber);
    }
    return map;
  }, [active.periods]);

  const subjectById = useMemo(
    () => new Map(active.subjects.map((s) => [s.id, s])),
    [active.subjects],
  );
  const subjectName = (id: string) => subjectById.get(id)?.name ?? "Subject";
  const subjectColor = (id: string) => {
    const sub = subjectById.get(id);
    return subjectColorVar(subjectColorIndex(sub ?? id));
  };

  const periodNumbers = [...new Set(active.periods.map((p) => p.periodNumber))].sort(
    (a, b) => a - b,
  );

  // Detect consecutive period numbers that have a >= 10 min break on at least one weekday
  const breakAfterPeriod = useMemo(() => {
    const map = new Map<number, string>();
    for (let i = 0; i < periodNumbers.length - 1; i++) {
      const n = periodNumbers[i];
      const nextN = periodNumbers[i + 1];
      for (const d of WEEKDAYS) {
        const list = byDay.get(d.n) ?? [];
        const p1 = list.find((p) => p.periodNumber === n);
        const p2 = list.find((p) => p.periodNumber === nextN);
        if (p1 && p2) {
          const gap = parseTimeMinutes(p2.startTime) - parseTimeMinutes(p1.endTime);
          if (gap >= 10) {
            map.set(n, `${p1.endTime}–${p2.startTime}`);
            break;
          }
        }
      }
    }
    return map;
  }, [byDay, periodNumbers]);

  function isCurrentPeriod(p: Period): boolean {
    return p.id === currentPeriodId;
  }

  function openNewPeriod(targetDay: number, targetPeriodNumber?: number) {
    const usedOnDay = new Set(
      (byDay.get(targetDay) ?? []).map((p) => p.periodNumber),
    );
    let pNum = targetPeriodNumber;
    if (pNum === undefined) {
      pNum = 1;
      for (let n = 1; n <= 12; n++) {
        if (!usedOnDay.has(n)) {
          pNum = n;
          break;
        }
      }
    }
    const sample = active.periods.find((p) => p.periodNumber === pNum);
    setEditing({
      mode: "new",
      dayOfWeek: targetDay,
      periodNumber: pNum,
      startTime: sample?.startTime,
      endTime: sample?.endTime,
    });
  }

  async function remove(p: Period) {
    const hasMarks = active.attendance.some((a) => a.periodId === p.id);
    if (hasMarks && !confirm("Delete this period? Marks for it will be removed.")) return;
    const backup = { ...p };
    try {
      await mut.deletePeriod.mutateAsync(p.id);
      if (hasMarks) {
        toast.success("Period removed.");
      } else {
        undoToast("Period removed.", async () => {
          await mut.upsertPeriod.mutateAsync({
            semesterId: backup.semesterId,
            subjectId: backup.subjectId,
            dayOfWeek: backup.dayOfWeek,
            periodNumber: backup.periodNumber,
            startTime: backup.startTime,
            endTime: backup.endTime,
            teacherName: backup.teacherName,
          });
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete.");
    }
  }

  if (snap.isLoading || !snapshot) {
    return (
      <AppShell>
        <div className="space-y-3">
          <Skeleton className="h-9 w-36" />
          <div className="flex gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-11 w-16 rounded-full" />
            ))}
          </div>
          <Skeleton className="h-24 rounded-[var(--radius-xl)]" />
          <Skeleton className="h-24 rounded-[var(--radius-xl)]" />
          <Skeleton className="h-24 rounded-[var(--radius-xl)]" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Routine</h1>
          <p className="text-sm text-ink-soft">
            {active.semester ? (
              <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span>
                  {active.semester.semesterName}
                  {active.semester.startDate
                    ? ` · started ${active.semester.startDate}`
                    : " · no start date"}
                </span>
                <button
                  type="button"
                  onClick={() => setEditingRoutine(true)}
                  className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                >
                  <Pencil className="size-3" />
                  Edit
                </button>
              </span>
            ) : (
              "Monday–Saturday. Different papers, different hours."
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => setImporting(true)}
            disabled={!active.semester}
          >
            <Upload className="size-4" />
            <span className="hidden sm:inline">Import CSV</span>
          </Button>
          <Button
            variant="outline"
            onClick={() => setSharing(true)}
            disabled={!active.semester || active.subjects.length === 0}
          >
            <Share2 className="size-4" />
            <span className="hidden sm:inline">Share</span>
          </Button>
          <Button
            onClick={() => openNewPeriod(day)}
            disabled={!active.semester}
          >
            <Plus className="size-4" />
            <span className="hidden sm:inline">Period</span>
          </Button>
        </div>
      </div>

      {!active.semester ? (
        <p className="mt-6 text-ink-soft">Set up a semester first.</p>
      ) : active.subjects.length === 0 && active.periods.length === 0 ? (
        <Card className="mt-6 p-6">
          <div className="mb-2 inline-flex size-10 items-center justify-center rounded-[var(--radius-md)] bg-paper text-accent">
            <CalendarRange className="size-5" aria-hidden />
          </div>
          <h2 className="font-display text-xl font-semibold">No timetable yet</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Import your weekly classes from a CSV spreadsheet, or add periods one by one.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => setImporting(true)}>
              <Upload className="size-4" />
              Import your routine from CSV
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <div className="mt-5 flex gap-2 overflow-x-auto pb-1 md:hidden">
            {WEEKDAYS.map((d) => {
              const count = (byDay.get(d.n) ?? []).length;
              const isTodayTab = todayDow === d.n;
              return (
                <button
                  key={d.n}
                  type="button"
                  onClick={() => setDay(d.n)}
                  className={cn(
                    "relative inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium",
                    day === d.n
                      ? "bg-accent text-accent-fg"
                      : isTodayTab
                        ? "border-2 border-accent bg-page text-accent shadow-[var(--shadow-card)]"
                        : "bg-page text-ink-soft shadow-[var(--shadow-card)]",
                  )}
                >
                  <span>{d.short}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none",
                      day === d.n
                        ? "bg-accent-fg/20 text-accent-fg"
                        : "bg-line text-ink-soft",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <ul className="mt-4 space-y-2 md:hidden">
            {(byDay.get(day) ?? []).map((p, idx, arr) => {
              const prev = idx > 0 ? arr[idx - 1] : null;
              const breakGap = prev
                ? parseTimeMinutes(p.startTime) - parseTimeMinutes(prev.endTime)
                : 0;
              const current = isCurrentPeriod(p);
              const color = subjectColor(p.subjectId);

              return (
                <React.Fragment key={p.id}>
                  {prev && breakGap >= 10 && (
                    <li
                      aria-label={`Break ${prev.endTime} to ${p.startTime}`}
                      className="flex items-center gap-2 py-1 text-xs font-medium text-ink-faint"
                    >
                      <span className="h-px flex-1 bg-line" />
                      <span>
                        Break {prev.endTime}–{p.startTime}
                      </span>
                      <span className="h-px flex-1 bg-line" />
                    </li>
                  )}
                  <li>
                    <Card
                      style={{ borderLeftColor: color }}
                      className={cn(
                        "flex items-start justify-between gap-3 border-l-4",
                        current && "ring-2 ring-accent",
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                            Period {p.periodNumber} · {p.startTime}–{p.endTime}
                          </p>
                          {current && (
                            <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-fg">
                              Now
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2">
                          <span
                            aria-hidden
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          <p className="truncate font-medium">{subjectName(p.subjectId)}</p>
                        </div>
                        <p className="text-sm text-ink-soft">{p.teacherName || "—"}</p>
                      </div>
                      <div className="flex shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit ${subjectName(p.subjectId)} period ${p.periodNumber}`}
                          className="grid size-11 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-paper"
                          onClick={() => setEditing({ mode: "edit", period: p })}
                        >
                          <Pencil className="size-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${subjectName(p.subjectId)} period ${p.periodNumber}`}
                          className="grid size-11 place-items-center rounded-[var(--radius-sm)] text-warn hover:bg-warn-soft"
                          onClick={() => void remove(p)}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </Card>
                  </li>
                </React.Fragment>
              );
            })}
            {(byDay.get(day) ?? []).length === 0 ? (
              <p className="text-sm text-ink-faint">No periods on {weekdayName(day)}.</p>
            ) : null}
          </ul>

          <div className="mt-6 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[720px] border-separate border-spacing-2">
              <thead>
                <tr>
                  <th className="w-16 text-left text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                    Period
                  </th>
                  {WEEKDAYS.map((d) => {
                    const isTodayCol = todayDow === d.n;
                    return (
                      <th
                        key={d.n}
                        className={cn(
                          "pb-1.5 text-left text-xs font-semibold uppercase tracking-[0.14em]",
                          isTodayCol
                            ? "border-b-2 border-accent text-accent"
                            : "text-ink-faint",
                        )}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          {d.full}
                          {isTodayCol && (
                            <span className="rounded-full bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold tracking-normal">
                              Today
                            </span>
                          )}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {(periodNumbers.length ? periodNumbers : [1]).map((n) => {
                  const breakLabel = breakAfterPeriod.get(n);
                  return (
                    <React.Fragment key={n}>
                      <tr>
                        <td className="align-top pt-3 text-sm font-medium text-ink-soft">{n}</td>
                        {WEEKDAYS.map((d) => {
                          const cell = (byDay.get(d.n) ?? []).find((p) => p.periodNumber === n);
                          const color = cell ? subjectColor(cell.subjectId) : undefined;
                          const current = cell ? isCurrentPeriod(cell) : false;
                          return (
                            <td key={d.n} className="align-top">
                              {cell ? (
                                <button
                                  type="button"
                                  onClick={() => setEditing({ mode: "edit", period: cell })}
                                  style={{
                                    backgroundColor: `color-mix(in srgb, ${color} 14%, var(--color-page))`,
                                  }}
                                  className={cn(
                                    "w-full rounded-[var(--radius-md)] p-3 text-left shadow-[var(--shadow-card)] transition-opacity hover:opacity-90",
                                    current && "ring-2 ring-accent",
                                  )}
                                >
                                  <div className="flex items-start justify-between gap-1">
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <span
                                        aria-hidden
                                        className="size-2 shrink-0 rounded-full"
                                        style={{ backgroundColor: color }}
                                      />
                                      <span className="truncate font-medium leading-snug">
                                        {subjectName(cell.subjectId)}
                                      </span>
                                    </span>
                                    {current && (
                                      <span className="shrink-0 rounded bg-accent px-1.5 py-0.5 text-[9px] font-bold uppercase text-accent-fg">
                                        Now
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-xs text-ink-faint">
                                    {cell.startTime}–{cell.endTime}
                                  </p>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={`Add ${d.full} period ${n}`}
                                  onClick={() => openNewPeriod(d.n, n)}
                                  className="flex h-16 w-full items-center justify-center rounded-[var(--radius-md)] border border-dashed border-line text-ink-faint hover:border-line-strong"
                                >
                                  <Plus className="size-4" />
                                </button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                      {breakLabel && (
                        <tr>
                          <td
                            colSpan={7}
                            className="py-0.5 text-center text-[11px] font-medium text-ink-faint"
                          >
                            <div className="flex items-center gap-2">
                              <span className="h-px flex-1 bg-line" />
                              <span>Break {breakLabel}</span>
                              <span className="h-px flex-1 bg-line" />
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editing !== null && active.semester ? (
        <PeriodDialog
          period={editing.mode === "edit" ? editing.period : null}
          semesterId={active.semester.id}
          subjects={active.subjects}
          allPeriods={active.periods}
          defaultDay={editing.mode === "new" ? editing.dayOfWeek : editing.period.dayOfWeek}
          defaultPeriodNumber={
            editing.mode === "new" ? editing.periodNumber : editing.period.periodNumber
          }
          defaultStartTime={editing.mode === "new" ? editing.startTime : undefined}
          defaultEndTime={editing.mode === "new" ? editing.endTime : undefined}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {sharing && active.semester ? (
        <ShareDialog
          semesterId={active.semester.id}
          onClose={() => setSharing(false)}
        />
      ) : null}

      {importing && active.semester ? (
        <ImportCsvDialog
          semesterId={active.semester.id}
          subjects={active.subjects}
          periods={active.periods}
          attendance={active.attendance}
          onClose={() => setImporting(false)}
        />
      ) : null}

      <EditRoutineDialog
        routine={active.semester}
        open={editingRoutine}
        onOpenChange={setEditingRoutine}
      />
    </AppShell>
  );
}

function PeriodDialog({
  period,
  semesterId,
  subjects,
  allPeriods,
  defaultDay,
  defaultPeriodNumber,
  defaultStartTime,
  defaultEndTime,
  onClose,
}: {
  period: Period | null;
  semesterId: string;
  subjects: Subject[];
  allPeriods: Period[];
  defaultDay: number;
  defaultPeriodNumber: number;
  defaultStartTime?: string;
  defaultEndTime?: string;
  onClose: () => void;
}) {
  const mut = useRollbookMutations();
  const [creatingSubject, setCreatingSubject] = useState(
    !period && subjects.length === 0,
  );
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectCode, setNewSubjectCode] = useState("");
  const [subjectId, setSubjectId] = useState(period?.subjectId ?? subjects[0]?.id ?? "");
  const [dayOfWeek, setDayOfWeek] = useState(period?.dayOfWeek ?? defaultDay);
  const [periodNumber, setPeriodNumber] = useState(
    period?.periodNumber ?? defaultPeriodNumber,
  );
  const [startTime, setStartTime] = useState(
    period?.startTime ?? defaultStartTime ?? "09:00",
  );
  const [endTime, setEndTime] = useState(
    period?.endTime ?? defaultEndTime ?? "09:50",
  );
  const [replaceExisting, setReplaceExisting] = useState(false);

  // Prefill teacher: for new periods use the primary teacher for that subject
  const resolveInitialTeacher = (sId: string) => {
    const subj = subjects.find((s) => s.id === sId) ?? null;
    if (!subj) return "";
    if (period) return period.teacherName;
    return subj.teachers[0] ?? subj.defaultTeacher ?? "";
  };
  const [teacherName, setTeacherName] = useState(() => resolveInitialTeacher(subjectId));

  // Detect slot conflict with any existing period (other than the one currently edited)
  const conflictingPeriod = useMemo(
    () =>
      allPeriods.find(
        (p) =>
          p.dayOfWeek === dayOfWeek &&
          p.periodNumber === periodNumber &&
          p.id !== period?.id,
      ) ?? null,
    [allPeriods, dayOfWeek, periodNumber, period?.id],
  );
  const conflictingSubjectName = conflictingPeriod
    ? (subjects.find((s) => s.id === conflictingPeriod.subjectId)?.name ?? "another subject")
    : null;

  // "Copy to…" UI state
  const [copying, setCopying] = useState(false);
  type Slot = { dayOfWeek: number; periodNumber: number };
  const [selectedSlots, setSelectedSlots] = useState<Slot[]>([]);
  const [copyDay, setCopyDay] = useState<number>(WEEKDAYS[0].n);
  const [copyPeriodNum, setCopyPeriodNum] = useState(1);

  // Teacher autocomplete list for the currently selected subject
  const teacherOptions = useMemo(() => {
    const subj = subjects.find((s) => s.id === subjectId);
    if (!subj) return [];
    return teacherNamesForSubject(allPeriods, subj);
  }, [subjectId, allPeriods, subjects]);

  const datalistId = `teacher-options-${subjectId}`;

  // Overwrite warnings for copy destinations
  const slotHasPeriod = (day: number, num: number) =>
    allPeriods.some((p) => p.dayOfWeek === day && p.periodNumber === num);

  const isCurrentSlot = (day: number, num: number) =>
    period !== null && period.dayOfWeek === day && period.periodNumber === num;

  const toggleSlot = (day: number, num: number) => {
    setSelectedSlots((prev) => {
      const existing = prev.findIndex((s) => s.dayOfWeek === day && s.periodNumber === num);
      return existing >= 0
        ? prev.filter((_, i) => i !== existing)
        : [...prev, { dayOfWeek: day, periodNumber: num }];
    });
  };

  const isSlotSelected = (day: number, num: number) =>
    selectedSlots.some((s) => s.dayOfWeek === day && s.periodNumber === num);

  async function handleCopyConfirm() {
    if (selectedSlots.length === 0) return;
    try {
      await Promise.all(
        selectedSlots.map((slot) =>
          mut.upsertPeriod.mutateAsync({
            semesterId,
            subjectId,
            dayOfWeek: slot.dayOfWeek,
            periodNumber: slot.periodNumber,
            startTime,
            endTime,
            teacherName,
            replaceExisting: true,
          }),
        ),
      );
      toast.success(
        selectedSlots.length === 1
          ? "Period copied to 1 slot."
          : `Period copied to ${selectedSlots.length} slots.`,
      );
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not copy period.");
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (conflictingPeriod && !replaceExisting) {
      toast.error("This slot is already used. Change day/period or tick Replace existing.");
      return;
    }
    const trimmedTeacher = teacherName.trim();
    try {
      let targetSubjectId = subjectId;
      if (creatingSubject) {
        const trimmedName = newSubjectName.trim();
        if (!trimmedName) {
          toast.error("Enter a subject name.");
          return;
        }
        const created = await mut.upsertSubject.mutateAsync({
          semesterId,
          name: trimmedName,
          code: newSubjectCode.trim() || null,
          teachers: trimmedTeacher ? [trimmedTeacher] : [],
          defaultTeacher: trimmedTeacher || null,
        });
        targetSubjectId = created.id;
      }

      await mut.upsertPeriod.mutateAsync({
        id: period?.id,
        semesterId,
        subjectId: targetSubjectId,
        dayOfWeek,
        periodNumber,
        startTime,
        endTime,
        teacherName: trimmedTeacher,
        replaceExisting: Boolean(conflictingPeriod && replaceExisting),
      });

      // Append newly typed teacher name to existing subject's teachers list if not already present
      if (!creatingSubject) {
        const subj = subjects.find((s) => s.id === targetSubjectId);
        if (
          subj &&
          trimmedTeacher &&
          !subj.teachers.some((t) => t.toLowerCase() === trimmedTeacher.toLowerCase()) &&
          subj.teachers.length < 10
        ) {
          const nextTeachers = [...subj.teachers, trimmedTeacher];
          await mut.upsertSubject.mutateAsync({
            id: targetSubjectId,
            semesterId,
            name: subj.name,
            code: subj.code,
            teachers: nextTeachers,
            defaultTeacher: nextTeachers[0] ?? null,
            description: subj.description,
          });
        }
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save period.");
    }
  }

  if (copying) {
    const overwriteSlots = selectedSlots.filter((s) =>
      slotHasPeriod(s.dayOfWeek, s.periodNumber),
    );
    return (
      <Dialog
        open
        onOpenChange={(o) => { if (!o) onClose(); }}
        title="Copy to…"
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-soft">
            Pick destination day + period slots. The source period's subject,
            teacher, and times will be copied.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Day">
              <Select value={String(copyDay)} onChange={(e) => setCopyDay(Number(e.target.value))}>
                {WEEKDAYS.map((d) => (
                  <option key={d.n} value={d.n}>{d.full}</option>
                ))}
              </Select>
            </Field>
            <Field label="Period no.">
              <Input
                type="number"
                min={1}
                max={12}
                value={copyPeriodNum}
                onChange={(e) => setCopyPeriodNum(Number(e.target.value) || 1)}
              />
            </Field>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={() => {
              if (!isCurrentSlot(copyDay, copyPeriodNum)) {
                toggleSlot(copyDay, copyPeriodNum);
              }
            }}
            disabled={isCurrentSlot(copyDay, copyPeriodNum)}
          >
            {isCurrentSlot(copyDay, copyPeriodNum)
              ? "That's the source slot"
              : isSlotSelected(copyDay, copyPeriodNum)
              ? "✓ Remove slot"
              : "+ Add slot"}
          </Button>

          {selectedSlots.length > 0 && (
            <ul className="mt-1 space-y-1 text-sm">
              {selectedSlots.map((s) => (
                <li
                  key={`${s.dayOfWeek}-${s.periodNumber}`}
                  className="flex items-center justify-between rounded-[var(--radius-sm)] bg-paper px-3 py-1.5"
                >
                  <span>
                    {WEEKDAYS.find((d) => d.n === s.dayOfWeek)?.full} · Period {s.periodNumber}
                    {slotHasPeriod(s.dayOfWeek, s.periodNumber) && (
                      <span className="ml-1 text-warn text-xs">(will overwrite)</span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="text-warn text-xs"
                    onClick={() => toggleSlot(s.dayOfWeek, s.periodNumber)}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          {overwriteSlots.length > 0 && (
            <p className="rounded-[var(--radius-sm)] bg-warn-soft px-3 py-2 text-sm text-warn">
              {overwriteSlots.length === 1
                ? "1 slot already has a period and will be overwritten."
                : `${overwriteSlots.length} slots already have periods and will be overwritten.`}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setCopying(false)}>
              ← Back
            </Button>
            <Button
              type="button"
              className="ml-auto"
              disabled={selectedSlots.length === 0 || mut.upsertPeriod.isPending}
              onClick={() => void handleCopyConfirm()}
            >
              {mut.upsertPeriod.isPending
                ? "Copying…"
                : `Copy to ${selectedSlots.length} slot${selectedSlots.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={period ? "Edit period" : "Add period"}
    >
      <datalist id={datalistId}>
        {teacherOptions.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <form
        className="space-y-3"
        onSubmit={(e) => void handleSave(e)}
      >
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="text-sm font-medium text-ink-soft">
              {creatingSubject ? "New subject" : "Subject"}
            </label>
            {subjects.length > 0 && (
              <button
                type="button"
                className="text-xs font-medium text-accent hover:underline"
                onClick={() => setCreatingSubject((v) => !v)}
              >
                {creatingSubject ? "Pick existing subject" : "+ New subject"}
              </button>
            )}
          </div>
          {creatingSubject ? (
            <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
              <Input
                value={newSubjectName}
                onChange={(e) => setNewSubjectName(e.target.value)}
                placeholder="Subject name"
                required
                maxLength={120}
              />
              <Input
                value={newSubjectCode}
                onChange={(e) => setNewSubjectCode(e.target.value)}
                placeholder="Code (optional)"
                maxLength={40}
              />
            </div>
          ) : (
            <Select
              value={subjectId}
              onChange={(e) => {
                const newId = e.target.value;
                setSubjectId(newId);
                // Only prefill teacher when adding new (don't clobber edit values)
                if (!period) {
                  const subj = subjects.find((s) => s.id === newId) ?? null;
                  if (subj) setTeacherName(subj.teachers[0] ?? subj.defaultTeacher ?? "");
                } else {
                  const subj = subjects.find((s) => s.id === newId);
                  const t = subj?.teachers[0] ?? subj?.defaultTeacher;
                  if (t && !teacherName) setTeacherName(t);
                }
              }}
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Day">
            <Select
              value={String(dayOfWeek)}
              onChange={(e) => {
                setDayOfWeek(Number(e.target.value));
                setReplaceExisting(false);
              }}
            >
              {WEEKDAYS.map((d) => (
                <option key={d.n} value={d.n}>
                  {d.full}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Period no.">
            <Input
              type="number"
              min={1}
              max={12}
              value={periodNumber}
              onChange={(e) => {
                setPeriodNumber(Number(e.target.value) || 1);
                setReplaceExisting(false);
              }}
            />
          </Field>
        </div>
        {conflictingPeriod && (
          <div className="space-y-2 rounded-[var(--radius-md)] border border-warn/40 bg-warn-soft p-3 text-xs text-warn">
            <p>
              Slot already has <strong>{conflictingSubjectName}</strong> (
              {conflictingPeriod.startTime}–{conflictingPeriod.endTime}).
            </p>
            <label className="flex min-h-8 cursor-pointer items-center gap-2 font-medium text-ink">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
              />
              Replace existing period in this slot
            </label>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts">
            <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </Field>
          <Field label="Ends">
            <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </Field>
        </div>
        <Field label="Teacher for this slot">
          <Input
            list={datalistId}
            value={teacherName}
            onChange={(e) => setTeacherName(e.target.value)}
            placeholder="Pick or type a teacher"
          />
        </Field>
        <div className="flex gap-2 pt-1">
          {period ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="text-warn"
                onClick={async () => {
                  if (!confirm("Delete this period?")) return;
                  await mut.deletePeriod.mutateAsync(period.id);
                  onClose();
                }}
              >
                Delete
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => { setSelectedSlots([]); setCopying(true); }}
              >
                Copy to…
              </Button>
            </>
          ) : null}
          <Button
            type="submit"
            className="ml-auto"
            disabled={
              mut.upsertPeriod.isPending ||
              mut.upsertSubject.isPending ||
              (Boolean(conflictingPeriod) && !replaceExisting)
            }
          >
            {mut.upsertPeriod.isPending || mut.upsertSubject.isPending
              ? "Saving…"
              : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}


function ShareDialog({ semesterId, onClose }: { semesterId: string; onClose: () => void }) {
  const [loading, setLoading] = useState(false);
  const [shareId, setShareId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const inviteUrl = shareId ? `${window.location.origin}/invite/${shareId}` : "";
  const qrUrl = shareId ? `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(inviteUrl)}` : "";

  async function generate() {
    try {
      setLoading(true);
      const res = await createSharedRoutine({ data: { semesterId } });
      setShareId(res.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate share link.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Share Timetable">
      <div className="space-y-4 pt-2">
        <p className="text-sm text-ink-soft">
          Generate an invite link to let your classmates import this routine directly into their Rollbook.
        </p>

        {!shareId ? (
          <Button className="w-full" onClick={() => void generate()} disabled={loading}>
            {loading ? "Generating..." : "Generate Invite Link"}
          </Button>
        ) : (
          <div className="flex flex-col items-center gap-6 animate-in fade-in slide-in-from-bottom-2">
            <div className="rounded-[var(--radius-lg)] border border-line bg-white p-3 shadow-[var(--shadow-card)]">
              <img src={qrUrl} alt="QR Code for Timetable Invite" className="size-40" />
            </div>
            
            <div className="w-full space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-ink-faint">Invite Link</label>
              <div className="flex w-full items-center gap-2 rounded-[var(--radius-md)] border border-line bg-page p-1 pr-2 shadow-sm">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center text-ink-soft">
                  <LinkIcon className="size-4" />
                </div>
                <input
                  readOnly
                  value={inviteUrl}
                  className="flex-1 truncate bg-transparent text-sm text-ink outline-none"
                  onFocus={(e) => e.target.select()}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className={cn("h-8 shrink-0", copied && "text-green-600 border-green-600")}
                  onClick={() => {
                    navigator.clipboard.writeText(inviteUrl).then(() => {
                      setCopied(true);
                      toast.success("Link copied!");
                      setTimeout(() => setCopied(false), 2000);
                    });
                  }}
                >
                  {copied ? <Check className="size-3" /> : "Copy"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function downloadBlob(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function ImportCsvDialog({
  semesterId,
  subjects,
  periods,
  attendance,
  onClose,
}: {
  semesterId: string;
  subjects: Subject[];
  periods: Period[];
  attendance: AttendanceEntry[];
  onClose: () => void;
}) {
  const mut = useRollbookMutations();
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<RoutineCsvRow[]>([]);
  const [errors, setErrors] = useState<RoutineCsvError[]>([]);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const existingSlotSet = useMemo(() => {
    const set = new Set<string>();
    for (const p of periods) {
      set.add(`${p.dayOfWeek}-${p.periodNumber}`);
    }
    return set;
  }, [periods]);

  const existingNormNames = useMemo(
    () => new Set(subjects.map((s) => normalizeSubjectName(s.name))),
    [subjects],
  );
  const existingCodes = useMemo(() => {
    const set = new Set<string>();
    for (const s of subjects) {
      if (s.code) set.add(s.code.trim().toLowerCase());
    }
    return set;
  }, [subjects]);

  const isSubjectNew = (row: RoutineCsvRow) => {
    if (existingNormNames.has(normalizeSubjectName(row.subjectName))) return false;
    if (row.subjectCode && existingCodes.has(row.subjectCode.trim().toLowerCase())) return false;
    return true;
  };

  const replaceImpact = useMemo(() => {
    if (mode !== "replace" || rows.length === 0) {
      return { periodsToDelete: 0, marksToDelete: 0 };
    }
    const csvSlots = new Set(rows.map((r) => `${r.dayOfWeek}-${r.periodNumber}`));
    const deletedPeriodIds = new Set(
      periods
        .filter((p) => !csvSlots.has(`${p.dayOfWeek}-${p.periodNumber}`))
        .map((p) => p.id),
    );
    const marksToDelete = attendance.filter((a) => deletedPeriodIds.has(a.periodId)).length;
    return { periodsToDelete: deletedPeriodIds.size, marksToDelete };
  }, [mode, rows, periods, attendance]);

  const groupedByDay = useMemo(() => {
    const map = new Map<number, RoutineCsvRow[]>();
    for (const r of rows) {
      const list = map.get(r.dayOfWeek) ?? [];
      list.push(r);
      map.set(r.dayOfWeek, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.periodNumber - b.periodNumber);
    }
    return map;
  }, [rows]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setServerError(null);
    setConfirmReplace(false);
    if (!file) {
      setFileName(null);
      setRows([]);
      setErrors([]);
      return;
    }
    setFileName(file.name);
    const text = await file.text();
    const parsed = parseRoutineCsv(text);
    setRows(parsed.rows);
    setErrors(parsed.errors);
  }

  async function handleImport() {
    if (errors.length > 0 || rows.length === 0) return;
    setServerError(null);
    try {
      const res = await mut.importRoutineCsv.mutateAsync({
        semesterId,
        mode,
        rows: rows.map(({ line: _line, ...rest }) => rest),
      });
      const parts = [
        `${res.periodsCreated} created`,
        `${res.periodsUpdated} updated`,
      ];
      if (res.subjectsCreated > 0) parts.push(`${res.subjectsCreated} new subjects`);
      if (res.teachersAdded > 0) parts.push(`${res.teachersAdded} teachers added`);
      if (res.periodsDeleted > 0) parts.push(`${res.periodsDeleted} periods removed`);
      toast.success(`Routine imported (${parts.join(", ")}).`);
      onClose();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Failed to import routine CSV.");
    }
  }

  const canSubmit =
    rows.length > 0 &&
    errors.length === 0 &&
    (mode === "merge" || confirmReplace) &&
    !mut.importRoutineCsv.isPending;

  return (
    <Dialog wide open onOpenChange={(o) => { if (!o) onClose(); }} title="Import routine from CSV">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline"
            onClick={() => downloadBlob(ROUTINE_CSV_TEMPLATE, "routine-template.csv")}
          >
            <Download className="size-3.5" />
            Download template
          </button>
          <span className="text-line-strong">·</span>
          <button
            type="button"
            disabled={periods.length === 0}
            className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline"
            onClick={() =>
              downloadBlob(
                buildRoutineCsv(periods, subjects),
                `rollbook-routine-${localISODate()}.csv`,
              )
            }
          >
            <Download className="size-3.5" />
            Export current routine
          </button>
        </div>

        <Field label="Select CSV file">
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleFileSelect(e)}
            className="block w-full cursor-pointer rounded-[var(--radius-md)] border border-line bg-page p-2 text-sm text-ink file:mr-3 file:cursor-pointer file:rounded-[var(--radius-sm)] file:border-0 file:bg-accent/15 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-accent hover:file:bg-accent/25"
          />
          {fileName && (
            <p className="mt-1 text-xs text-ink-faint">
              Selected: {fileName}
            </p>
          )}
        </Field>

        {errors.length > 0 && (
          <div className="rounded-[var(--radius-md)] border border-warn/40 bg-warn-soft p-3 text-sm text-warn">
            <p className="font-semibold">
              {errors.length} {errors.length === 1 ? "error" : "errors"} found — fix the CSV and try again:
            </p>
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
              {errors.map((err, i) => (
                <li key={`${err.line}-${i}`}>
                  <span className="font-mono font-semibold">Line {err.line}:</span> {err.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {errors.length === 0 && rows.length > 0 && (
          <>
            <div className="space-y-2">
              <p className="text-sm font-medium text-ink">
                Preview ({rows.length} {rows.length === 1 ? "class" : "classes"})
              </p>
              <div className="grid max-h-72 gap-2.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
                {WEEKDAYS.filter((d) => groupedByDay.has(d.n)).map((d) => (
                  <div
                    key={d.n}
                    className="rounded-[var(--radius-md)] border border-line bg-paper p-2.5"
                  >
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                      {d.full}
                    </p>
                    <ul className="space-y-1.5">
                      {(groupedByDay.get(d.n) ?? []).map((r) => {
                        const isUpdate = existingSlotSet.has(`${r.dayOfWeek}-${r.periodNumber}`);
                        const isNewSub = isSubjectNew(r);
                        const existingMatch = subjects.find(
                          (s) =>
                            normalizeSubjectName(s.name) === normalizeSubjectName(r.subjectName) ||
                            (r.subjectCode &&
                              s.code &&
                              s.code.trim().toLowerCase() === r.subjectCode.trim().toLowerCase()),
                        );
                        const color = subjectColorVar(
                          subjectColorIndex(existingMatch ?? normalizeSubjectName(r.subjectName)),
                        );
                        return (
                          <li
                            key={`${r.dayOfWeek}-${r.periodNumber}`}
                            style={{
                              backgroundColor: `color-mix(in srgb, ${color} 14%, var(--color-page))`,
                            }}
                            className="rounded-[var(--radius-sm)] border border-line/60 px-2.5 py-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="font-semibold tabular-nums text-ink-soft">
                                P{r.periodNumber} · {r.startTime}–{r.endTime}
                              </span>
                              <span className="flex items-center gap-1">
                                {isUpdate && (
                                  <span className="rounded bg-warn/15 px-1.5 py-0.5 text-[10px] font-semibold text-warn">
                                    update
                                  </span>
                                )}
                                {isNewSub && (
                                  <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                                    new
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-1.5">
                              <span
                                aria-hidden
                                className="size-2 shrink-0 rounded-full"
                                style={{ backgroundColor: color }}
                              />
                              <span className="font-medium text-ink">{r.subjectName}</span>
                              {r.subjectCode && (
                                <span className="font-mono text-[10px] text-ink-faint">
                                  [{r.subjectCode}]
                                </span>
                              )}
                            </div>
                            {r.teacherName && (
                              <p className="mt-0.5 text-ink-soft">{r.teacherName}</p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-ink">Import mode</p>
              <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm">
                <input
                  type="radio"
                  name="csv-import-mode"
                  checked={mode === "merge"}
                  onChange={() => {
                    setMode("merge");
                    setConfirmReplace(false);
                  }}
                />
                <span>Merge (keep other periods)</span>
              </label>
              <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm">
                <input
                  type="radio"
                  name="csv-import-mode"
                  checked={mode === "replace"}
                  onChange={() => {
                    setMode("replace");
                    setConfirmReplace(false);
                  }}
                />
                <span>Replace routine (remove periods not in this file)</span>
              </label>
            </div>

            {mode === "replace" && (
              <div className="space-y-2 rounded-[var(--radius-md)] border border-warn/40 bg-warn-soft p-3 text-sm text-warn">
                <p>
                  Replace mode will permanently delete{" "}
                  <strong>{replaceImpact.periodsToDelete}</strong> existing{" "}
                  {replaceImpact.periodsToDelete === 1 ? "period" : "periods"} and{" "}
                  <strong>{replaceImpact.marksToDelete}</strong> attendance{" "}
                  {replaceImpact.marksToDelete === 1 ? "mark" : "marks"} not present in this CSV.
                </p>
                <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={confirmReplace}
                    onChange={(e) => setConfirmReplace(e.target.checked)}
                  />
                  I understand these periods and attendance marks will be deleted
                </label>
              </div>
            )}
          </>
        )}

        {serverError && (
          <p className="rounded-[var(--radius-md)] bg-warn-soft px-3 py-2 text-sm text-warn">
            {serverError}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleImport()}
          >
            {mut.importRoutineCsv.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Importing…
              </>
            ) : (
              `Import ${rows.length} ${rows.length === 1 ? "class" : "classes"}`
            )}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
