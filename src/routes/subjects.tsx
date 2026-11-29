import { createFileRoute, Link, Outlet, useMatch } from "@tanstack/react-router";
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Minus,
  Pencil,
  Plus,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { CreditForm } from "@/components/credit-form";
import { StatsLine } from "@/components/stats-line";
import { EditSubjectDialog, SubjectForm } from "@/components/subject-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { CREDIT_TYPES, weekdayName } from "@/lib/rollbook/days";
import {
  groupSubjectsByOrigin,
  statsForSubjectGroup,
  subjectTeacherLabel,
  teachersForSubjectGroup,
} from "@/lib/rollbook/derive";
import { formatNextClassStatus, nextClass } from "@/lib/rollbook/next-class";
import { selectActive, useRollbookMutations, useSnapshot } from "@/lib/rollbook/queries";
import { isActualAttendanceSafe } from "@/lib/rollbook/stats";
import { subjectColorIndex, subjectColorVar } from "@/lib/rollbook/subject-color";
import type { Subject } from "@/lib/rollbook/types";
import { cn } from "@/lib/utils";

type SortMode = "risk" | "az" | "lowest";
type FilterMode = "all" | "risk" | "safe" | "completed";

const SORT_STORAGE_KEY = "rollbook-subject-sort";

function readSortMode(): SortMode {
  if (typeof window === "undefined") return "risk";
  try {
    const val = window.localStorage.getItem(SORT_STORAGE_KEY);
    if (val === "risk" || val === "az" || val === "lowest") return val;
  } catch {
    // ignore storage failures
  }
  return "risk";
}

function saveSortMode(mode: SortMode) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SORT_STORAGE_KEY, mode);
  } catch {
    // ignore storage failures
  }
}

export const Route = createFileRoute("/subjects")({
  component: SubjectsRouteComponent,
});

function SubjectsRouteComponent() {
  const childMatch = useMatch({ from: "/subjects/$subjectId", shouldThrow: false });
  if (childMatch) {
    return <Outlet />;
  }
  return <SubjectsPage />;
}

function SubjectsPage() {
  const snap = useSnapshot();
  const snapshot = snap.data;
  const active = selectActive(snapshot);
  const threshold = snapshot?.profile?.thresholdPercent ?? 75;
  const mut = useRollbookMutations();

  const [addOpen, setAddOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [creditSubject, setCreditSubject] = useState<Subject | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>(() => readSortMode());
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const groups = useMemo(
    () => (snapshot ? Array.from(groupSubjectsByOrigin(snapshot).values()) : []),
    [snapshot],
  );
  const groupForSubject = useMemo(() => {
    const map = new Map<string, Subject[]>();
    for (const g of groups) {
      for (const s of g) {
        map.set(s.id, g);
      }
    }
    return map;
  }, [groups]);

  const enrichedSubjects = useMemo(() => {
    if (!snapshot) return [];
    const list = active.subjects.map((s) => {
      const group = groupForSubject.get(s.id) ?? [s];
      const st = statsForSubjectGroup(snapshot, group, threshold);
      const periods = active.periods
        .filter((p) => p.subjectId === s.id)
        .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.periodNumber - b.periodNumber);
      const actualSafe = st.hosted > 0 ? isActualAttendanceSafe(st, threshold) : true;
      const isAtRisk = st.hosted > 0 && (!actualSafe || st.creditNeeded > 0);
      return {
        subject: s,
        group,
        stats: st,
        periods,
        actualSafe,
        isAtRisk,
      };
    });

    const filtered = list.filter((item) => {
      if (filterMode === "all") return true;
      if (filterMode === "risk") return item.isAtRisk;
      if (filterMode === "safe") return item.stats.hosted > 0 && item.actualSafe;
      if (filterMode === "completed") return item.subject.closed;
      return true;
    });

    return filtered.slice().sort((a, b) => {
      if (sortMode === "az") {
        return a.subject.name.localeCompare(b.subject.name);
      }
      if (sortMode === "lowest") {
        const pctA = a.stats.rawPercent ?? 101;
        const pctB = b.stats.rawPercent ?? 101;
        if (pctA !== pctB) return pctA - pctB;
        return a.subject.name.localeCompare(b.subject.name);
      }
      // "risk": at risk first (highest shortfall / lowest % first), then safe, then unhosted
      if (a.isAtRisk !== b.isAtRisk) return a.isAtRisk ? -1 : 1;
      if (a.isAtRisk && b.isAtRisk) {
        if (a.stats.creditNeeded !== b.stats.creditNeeded) {
          return b.stats.creditNeeded - a.stats.creditNeeded;
        }
        return (a.stats.rawPercent ?? 0) - (b.stats.rawPercent ?? 0);
      }
      if ((a.stats.hosted > 0) !== (b.stats.hosted > 0)) {
        return a.stats.hosted > 0 ? -1 : 1;
      }
      return a.subject.name.localeCompare(b.subject.name);
    });
  }, [active.periods, active.subjects, filterMode, groupForSubject, snapshot, sortMode, threshold]);

  if (snap.isLoading || !snapshot) {
    return (
      <AppShell>
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-2">
            <Skeleton className="h-9 w-36" />
            <Skeleton className="h-4 w-48" />
          </div>
          <Skeleton className="h-10 w-24 rounded-[var(--radius-md)]" />
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-44 rounded-[var(--radius-xl)]" />
          <Skeleton className="h-44 rounded-[var(--radius-xl)]" />
          <Skeleton className="h-44 rounded-[var(--radius-xl)]" />
          <Skeleton className="h-44 rounded-[var(--radius-xl)]" />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Subjects</h1>
          <p className="text-sm text-ink-soft">
            {active.semester
              ? `${active.term?.name ?? active.semester.semesterName} · ${active.semester.courseName}`
              : "No active semester"}
          </p>
        </div>
        <div className="flex gap-2">
          {active.semester && active.subjects.length > 0 && (
            <Button
              variant="secondary"
              onClick={() => setArchiveOpen(true)}
              title="Archive this routine and start a fresh one"
            >
              <Archive className="size-4" />
              <span className="hidden sm:inline">Archive routine</span>
            </Button>
          )}
          <Button onClick={() => setAddOpen(true)} disabled={!active.semester}>
            <Plus className="size-4" />
            Add
          </Button>
        </div>
      </div>

      {active.subjects.length === 0 ? (
        <Card className="mt-6 p-6">
          <div className="mb-2 inline-flex size-10 items-center justify-center rounded-[var(--radius-md)] bg-paper text-accent">
            <BookOpen className="size-5" aria-hidden />
          </div>
          <h2 className="font-display text-xl font-semibold">No subjects yet</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Add the papers in your current routine so you can track attendance per subject.
          </p>
          <Button className="mt-4" onClick={() => setAddOpen(true)} disabled={!active.semester}>
            <Plus className="size-4" />
            Add subject
          </Button>
        </Card>
      ) : (
        <>
          {/* Sort & filter controls */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Sort subjects"
              className="flex max-w-full flex-wrap rounded-[var(--radius-md)] border border-line bg-page p-1"
            >
              {(
                [
                  { id: "risk", label: "At risk first" },
                  { id: "az", label: "A–Z" },
                  { id: "lowest", label: "Lowest %" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSortMode(opt.id);
                    saveSortMode(opt.id);
                  }}
                  className={cn(
                    "min-h-9 rounded-[var(--radius-sm)] px-3 text-xs font-semibold transition-colors",
                    sortMode === opt.id
                      ? "bg-accent text-accent-fg"
                      : "text-ink-soft hover:text-ink",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter subjects">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "risk", label: "At risk" },
                  { id: "safe", label: "Safe" },
                  { id: "completed", label: "Completed" },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilterMode(chip.id)}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors",
                    filterMode === chip.id
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-page text-ink-soft hover:border-line-strong",
                  )}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {enrichedSubjects.length === 0 ? (
            <Card className="mt-5 p-5">
              <p className="text-sm text-ink-soft">No subjects match this filter.</p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => setFilterMode("all")}
              >
                Show all subjects
              </Button>
            </Card>
          ) : (
            <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {enrichedSubjects.map(({ subject: s, group, stats: st, periods, actualSafe }) => {
                const colorVar = subjectColorVar(subjectColorIndex(s));
                const expanded = expandedId === s.id;
                const teacherLabel = subjectTeacherLabel(s, periods);
                const dayLabels = [
                  ...new Set(periods.map((p) => weekdayName(p.dayOfWeek, "short"))),
                ].join(" · ");
                const groupIds = new Set(group.map((g) => g.id));
                const recentCredits = snapshot.credits
                  .filter((c) => groupIds.has(c.subjectId))
                  .slice()
                  .sort((a, b) => (a.grantedOn < b.grantedOn ? 1 : -1))
                  .slice(0, 3);
                const groupTeachers = teachersForSubjectGroup(snapshot.periods, group);
                const subjectNext = nextClass(periods);
                const pendingWorkCount = (snapshot.submissions ?? []).filter(
                  (r) => groupIds.has(r.subjectId) && r.status === "pending",
                ).length;

                const borderClass =
                  st.hosted === 0
                    ? "border-l-line-strong"
                    : actualSafe
                      ? "border-l-safe"
                      : "border-l-warn";

                const shortfall =
                  st.creditNeeded > 0
                    ? st.creditNeeded
                    : st.attendToClear;

                return (
                  <li key={s.id} className="flex min-w-0 flex-col">
                    <Card
                      className={cn(
                        "min-w-0 overflow-hidden border-l-4 transition-shadow hover:shadow-[var(--shadow-card-hover,var(--shadow-card))]",
                        borderClass,
                        s.closed && "opacity-75",
                      )}
                    >
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <Link
                          to="/subjects/$subjectId"
                          params={{ subjectId: s.id }}
                          className="block min-w-0 flex-1 rounded-[var(--radius-sm)]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              aria-hidden
                              className="size-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: colorVar }}
                            />
                            <p
                              className={cn(
                                "truncate font-medium",
                                s.closed && "line-through text-ink-soft",
                              )}
                            >
                              {s.name}
                            </p>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-ink-faint">
                            {s.code ? (
                              <span className="mr-1.5 rounded bg-line px-1.5 py-0.5 font-mono text-[11px]">
                                {s.code}
                              </span>
                            ) : null}
                            {teacherLabel}
                          </p>
                        </Link>

                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-label={expanded ? `Collapse ${s.name}` : `Expand ${s.name}`}
                          onClick={() => setExpandedId(expanded ? null : s.id)}
                          className="-mr-1.5 -mt-1 grid size-11 shrink-0 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-paper"
                        >
                          <ChevronDown
                            className={cn(
                              "size-4 transition-transform duration-200",
                              expanded && "rotate-180",
                            )}
                          />
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-ink-faint">
                        {st.hosted === 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-paper px-2 py-0.5 text-[11px] font-medium text-ink-soft">
                            <Minus className="size-3" aria-hidden />
                            No classes yet
                          </span>
                        ) : actualSafe ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-safe-soft px-2 py-0.5 text-[11px] font-semibold text-safe">
                            <Check className="size-3" aria-hidden />
                            Safe
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-semibold text-warn">
                            <AlertTriangle className="size-3" aria-hidden />
                            Short by {Math.max(1, shortfall)}
                          </span>
                        )}
                        {periods.length > 0 && (
                          <span>
                            {periods.length} period{periods.length === 1 ? "" : "s"} · {dayLabels}
                          </span>
                        )}
                        {pendingWorkCount > 0 ? (
                          <span className="rounded-full bg-amber/15 px-2 py-0.5 text-[10px] font-semibold text-amber">
                            {pendingWorkCount} pending task{pendingWorkCount === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-3 min-w-0">
                        <StatsLine stats={st} threshold={threshold} compact />
                      </div>

                      {/* Animated inline expand panel */}
                      <div
                        className={cn(
                          "grid min-w-0 transition-[grid-template-rows] duration-200 ease-out",
                          expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                        )}
                      >
                        <div className="min-w-0 overflow-hidden">
                          <div className="mt-3 space-y-3 border-t border-line pt-3 text-xs break-words">
                            <div>
                              <p className="font-semibold uppercase tracking-[0.12em] text-ink-faint">
                                Teachers
                              </p>
                              <p className="mt-0.5 text-ink-soft">
                                {groupTeachers.length > 0 ? groupTeachers.join(", ") : "No teacher set"}
                              </p>
                            </div>

                            {subjectNext && (
                              <div className="flex items-center gap-1.5 text-ink-soft">
                                <Clock className="size-3.5 text-accent" aria-hidden />
                                <span>
                                  Next class: {formatNextClassStatus(subjectNext)} ({subjectNext.period.startTime}–{subjectNext.period.endTime})
                                </span>
                              </div>
                            )}

                            <div>
                              <p className="font-semibold uppercase tracking-[0.12em] text-ink-faint">
                                Recent credits
                              </p>
                              {recentCredits.length === 0 ? (
                                <p className="mt-0.5 text-ink-faint">None awarded.</p>
                              ) : (
                                <ul className="mt-1 space-y-1">
                                  {recentCredits.map((c) => (
                                    <li key={c.id} className="text-ink-soft">
                                      +{c.amount} ·{" "}
                                      {CREDIT_TYPES.find((t) => t.id === c.type)?.label ?? c.type} ·{" "}
                                      {c.grantedOn}
                                      {c.note ? ` — ${c.note}` : ""}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-2 pt-1">
                              <Link to="/subjects/$subjectId" params={{ subjectId: s.id }}>
                                <Button size="sm">Open</Button>
                              </Link>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setCreditSubject(s)}
                              >
                                <Plus className="size-3.5" />
                                Add credit
                              </Button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </Card>

                    {/* Quick controls outside Card */}
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 px-1">
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-ink-soft select-none">
                        <input
                          type="checkbox"
                          className="accent-accent"
                          checked={s.closed}
                          onChange={(e) => {
                            void mut.setSubjectClosed
                              .mutateAsync({ id: s.id, closed: e.target.checked })
                              .then(() =>
                                toast.success(
                                  e.target.checked
                                    ? `${s.name} marked as completed.`
                                    : `${s.name} re-opened.`,
                                ),
                              )
                              .catch((err) =>
                                toast.error(
                                  err instanceof Error ? err.message : "Could not update.",
                                ),
                              );
                          }}
                        />
                        {s.closed ? "Completed" : "Mark completed"}
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit ${s.name}`}
                        onClick={() => setEditingSubject(s)}
                      >
                        <Pencil className="size-3.5" />
                        Edit
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {/* ── Add subject dialog ── */}
      <Dialog open={addOpen} onOpenChange={setAddOpen} title="Add subject">
        <SubjectForm
          key={addOpen ? "open" : "closed"}
          busy={mut.upsertSubject.isPending}
          onSubmit={async (data) => {
            if (!active.semester) return;
            try {
              await mut.upsertSubject.mutateAsync({
                semesterId: active.semester.id,
                name: data.name,
                code: data.code,
                teachers: data.teachers,
                defaultTeacher: data.teachers[0] ?? null,
                description: data.description,
              });
              setAddOpen(false);
              toast.success("Subject added.");
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not add subject.");
            }
          }}
        />
      </Dialog>

      {/* ── Edit subject dialog ── */}
      {editingSubject && (
        <EditSubjectDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditingSubject(null);
          }}
          subject={editingSubject}
        />
      )}

      {/* ── Quick add credit dialog ── */}
      <Dialog
        open={creditSubject !== null}
        onOpenChange={(open) => {
          if (!open) setCreditSubject(null);
        }}
        title={creditSubject ? `Add credit · ${creditSubject.name}` : "Add credit"}
      >
        <p className="mb-3 text-sm text-ink-soft">
          Credit lowers how many classes you still need. It does not change your attendance percentage.
        </p>
        {creditSubject && (
          <CreditForm
            key={creditSubject.id}
            subject={creditSubject}
            busy={mut.addCreditGrant.isPending}
            onSubmit={async (data) => {
              try {
                await mut.addCreditGrant.mutateAsync({
                  subjectId: creditSubject.id,
                  ...data,
                });
                setCreditSubject(null);
                toast.success("Credit added.");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not add credit.");
              }
            }}
          />
        )}
      </Dialog>

      {/* ── Archive routine dialog ── */}
      {active.semester && (
        <ArchiveRoutineDialog
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          currentSemester={active.semester}
        />
      )}
    </AppShell>
  );
}

// ── Archive routine dialog ────────────────────────────────────────────────────

function ArchiveRoutineDialog({
  open,
  onOpenChange,
  currentSemester,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  currentSemester: { id: string; semesterName: string; courseName: string };
}) {
  const mut = useRollbookMutations();
  const [newName, setNewName] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Archive routine & start fresh">
      <div className="mb-4 rounded-[var(--radius-md)] bg-paper px-3 py-2.5 text-sm text-ink-soft">
        <p className="font-medium text-ink">What this does</p>
        <ul className="mt-1.5 space-y-1 text-xs">
          <li>• The current routine ("{currentSemester.semesterName}") is archived — its attendance history is kept.</li>
          <li>• A new routine is created in this semester with the same subjects copied over.</li>
          <li>• The new routine starts with a <strong>blank timetable</strong> — add your updated routine from scratch.</li>
          <li>• Teachers, codes, and notes on each subject carry over.</li>
        </ul>
      </div>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!newName.trim()) return;
          try {
            await mut.archiveRoutine.mutateAsync({
              semesterId: currentSemester.id,
              newSemesterName: newName.trim(),
            });
            onOpenChange(false);
            setNewName("");
            toast.success("Routine archived. Add your new timetable periods.");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not archive routine.");
          }
        }}
      >
        <Field label="Name for the new routine">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={`e.g. ${currentSemester.semesterName} (revised)`}
            required
          />
        </Field>
        <Button
          type="submit"
          className="w-full"
          disabled={mut.archiveRoutine.isPending || !newName.trim()}
        >
          {mut.archiveRoutine.isPending ? "Archiving…" : "Archive & start fresh"}
        </Button>
      </form>
    </Dialog>
  );
}
