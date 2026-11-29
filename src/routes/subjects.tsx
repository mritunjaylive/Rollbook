import { createFileRoute, Link, Outlet, useMatch } from "@tanstack/react-router";
import { Archive, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { CreditForm } from "@/components/credit-form";
import { StatsLine } from "@/components/stats-line";
import { EditSubjectDialog, SubjectForm } from "@/components/subject-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { weekdayName } from "@/lib/rollbook/days";
import {
  groupSubjectsByOrigin,
  statsForSubject,
  statsForSubjectGroup,
  subjectTeacherLabel,
} from "@/lib/rollbook/derive";
import { selectActive, useRollbookMutations, useSnapshot } from "@/lib/rollbook/queries";
import { isActualAttendanceSafe } from "@/lib/rollbook/stats";
import type { Subject } from "@/lib/rollbook/types";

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

  const groups = snapshot ? Array.from(groupSubjectsByOrigin(snapshot).values()) : [];
  const groupForSubject = new Map<string, Subject[]>();
  for (const g of groups) {
    for (const s of g) {
      groupForSubject.set(s.id, g);
    }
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
        <p className="mt-6 text-ink-soft">No subjects yet. Add the papers you attend.</p>
      ) : (
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {active.subjects.map((s) => {
            const group = groupForSubject.get(s.id);
            const st = snapshot && group
              ? statsForSubjectGroup(snapshot, group, threshold)
              : snapshot
                ? statsForSubject(snapshot, s.id, threshold)
                : null;

            // Periods for this subject in the active semester
            const periods = active.periods
              .filter((p) => p.subjectId === s.id)
              .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.periodNumber - b.periodNumber);

            const teacherLabel = subjectTeacherLabel(s, periods);

            // Day abbreviations for the schedule preview, e.g. "Mon · Wed · Fri"
            const dayLabels = [
              ...new Set(periods.map((p) => weekdayName(p.dayOfWeek, "short"))),
            ].join(" · ");

            return (
              <li key={s.id} className="flex flex-col">
                <Link
                  to="/subjects/$subjectId"
                  params={{ subjectId: s.id }}
                  className="block"
                >
                  <Card
                    className={`transition-shadow hover:shadow-[var(--shadow-card-hover,var(--shadow-card))] ${
                      s.closed ? "opacity-60" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p
                          className={`truncate font-medium ${s.closed ? "line-through text-ink-soft" : ""}`}
                        >
                          {s.name}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-ink-faint">
                          {s.code ? (
                            <span className="mr-1.5 rounded bg-line px-1.5 py-0.5 font-mono text-[11px]">
                              {s.code}
                            </span>
                          ) : null}
                          {teacherLabel}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {st && st.teacherCredit > 0 && (
                          <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
                            +{st.teacherCredit} credit
                          </span>
                        )}
                        {/* attendance % badge */}
                        {st?.rawPercent != null && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                              isActualAttendanceSafe(st, threshold)
                                ? "bg-safe/15 text-safe"
                                : "bg-warn/15 text-warn"
                            }`}
                          >
                            {st.rawPercent.toFixed(0)}%
                          </span>
                        )}
                      </div>
                    </div>

                    {/* schedule preview */}
                    {periods.length > 0 && (
                      <p className="mt-2 text-xs text-ink-faint">
                        {periods.length} period{periods.length === 1 ? "" : "s"} ·{" "}
                        {dayLabels}
                      </p>
                    )}

                    {st ? (
                      <div className="mt-3">
                        <StatsLine stats={st} threshold={threshold} compact />
                      </div>
                    ) : null}
                  </Card>
                </Link>

                {/* Controls outside the Link so tapping doesn't navigate */}
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
                  <label className="flex min-h-9 cursor-pointer items-center gap-2 text-xs text-ink-faint select-none">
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
                    {s.closed ? "Completed — no more classes" : "Mark as completed"}
                  </label>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setCreditSubject(s)}
                    >
                      <Plus className="size-3.5" />
                      Add credit
                    </Button>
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
                </div>
              </li>
            );
          })}
        </ul>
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
