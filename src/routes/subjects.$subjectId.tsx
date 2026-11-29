import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import { Clock, Pencil, Plus, Trash2 } from "lucide-react";
import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { CreditForm } from "@/components/credit-form";
import { PercentRing } from "@/components/percent-ring";
import { StatsLine } from "@/components/stats-line";
import { SubjectAttendanceCalendar } from "@/components/subject-attendance-calendar";
import { EditSubjectDialog } from "@/components/subject-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { CREDIT_TYPES, WEEKDAYS } from "@/lib/rollbook/days";
import {
  groupSubjectsByOrigin,
  statsForSubjectGroup,
  subjectTeacherLabel,
  teacherNamesForSubject,
  teachersForSubjectGroup,
} from "@/lib/rollbook/derive";
import { selectActive, useRollbookMutations, useSnapshot } from "@/lib/rollbook/queries";
import { computeStats, isActualAttendanceSafe } from "@/lib/rollbook/stats";
import type { AttendanceStats, CreditGrant, Period, Subject } from "@/lib/rollbook/types";
import { parseISODate } from "@/lib/utils";

export const Route = createFileRoute("/subjects/$subjectId")({
  component: SubjectDetailPage,
});

function SubjectDetailPage() {
  const { subjectId } = Route.useParams();
  const navigate = useNavigate();
  const snap = useSnapshot();
  const snapshot = snap.data;
  const active = selectActive(snapshot);
  const subject = snapshot?.subjects.find((s) => s.id === subjectId);
  const threshold = snapshot?.profile?.thresholdPercent ?? 75;
  const mut = useRollbookMutations();
  const [creditOpen, setCreditOpen] = useState(false);
  const [editingCredit, setEditingCredit] = useState<CreditGrant | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [periodEditing, setPeriodEditing] = useState<Period | "new" | null>(null);

  if (!snapshot || !subject) {
    return (
      <AppShell>
        <p className="text-ink-soft">Subject not found.</p>
        <Link to="/subjects" className="mt-3 inline-block text-sm font-medium text-accent">
          ← Back
        </Link>
      </AppShell>
    );
  }

  const groups = Array.from(groupSubjectsByOrigin(snapshot).values());
  const group = groups.find((g) => g.some((s) => s.id === subject.id)) ?? [subject];
  const stats = statsForSubjectGroup(snapshot, group, threshold);
  const groupSubjectIds = new Set(group.map((s) => s.id));
  const credits = snapshot.credits
    .filter((c) => groupSubjectIds.has(c.subjectId))
    .slice()
    .sort((a, b) => (a.grantedOn < b.grantedOn ? 1 : a.grantedOn > b.grantedOn ? -1 : 0));
  const totalCreditsAwarded = credits.reduce((sum, c) => sum + c.amount, 0);

  // All periods for this subject in the active routine, sorted by day then period number
  const subjectPeriods = active.periods
    .filter((p) => p.subjectId === subject.id)
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.periodNumber - b.periodNumber);

  // Group periods by day
  const byDay = new Map<number, Period[]>();
  for (const p of subjectPeriods) {
    const list = byDay.get(p.dayOfWeek) ?? [];
    list.push(p);
    byDay.set(p.dayOfWeek, list);
  }

  // Combined attendance history across all routines in the term for this subject group
  const groupPeriods = snapshot.periods.filter((p) => groupSubjectIds.has(p.subjectId));
  const groupPeriodIds = new Set(groupPeriods.map((p) => p.id));
  const history = snapshot.attendance
    .filter((a) => groupPeriodIds.has(a.periodId))
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const noMore = subject.closed || Boolean(active.term?.classesOver ?? active.semester?.classesOver);

  // Unique teachers across all periods and subjects in this group
  const teachers = teachersForSubjectGroup(snapshot.periods, group);
  const subjectRoutine =
    snapshot.semesters.find((s) => s.id === subject.semesterId) ?? active.semester;

  return (
    <AppShell>
      <Link to="/subjects" className="text-sm font-medium text-accent">
        ← All subjects
      </Link>

      {/* ── Header ── */}
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-3xl font-semibold">{subject.name}</h1>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                subject.closed
                  ? "bg-line text-ink-soft"
                  : "bg-safe/15 text-safe"
              }`}
            >
              {subject.closed ? "Completed" : "Active"}
            </span>
          </div>
          {(subject.code || teachers.length > 0) && (
            <p className="mt-1 text-sm text-ink-soft">
              {[subject.code, teachers.join(", ")].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setEditOpen(true)}>
            <Pencil className="size-4" />
            Edit
          </Button>
          <Button onClick={() => setCreditOpen(true)}>Add credit</Button>
        </div>
      </div>

      {/* ── Subject details ── */}
      <Card className="mt-4 p-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Subject code
            </dt>
            <dd className="mt-0.5 font-mono text-ink">
              {subject.code || "Not set"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Teacher{teachers.length === 1 ? "" : "s"}
            </dt>
            <dd className="mt-0.5 text-ink">
              {teachers.length > 0 ? teachers.join(", ") : "No teacher set"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Routine / Semester
            </dt>
            <dd className="mt-0.5 text-ink">
              {active.term?.name
                ? `${active.term.name} · ${subjectRoutine?.semesterName ?? ""}`
                : subjectRoutine?.semesterName ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Weekly classes
            </dt>
            <dd className="mt-0.5 text-ink">
              {subjectPeriods.length}{" "}
              {subjectPeriods.length === 1 ? "period / week" : "periods / week"}
            </dd>
          </div>
          {subject.description ? (
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                Notes / description
              </dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-ink-soft">
                {subject.description}
              </dd>
            </div>
          ) : null}
        </dl>
      </Card>

      {/* ── Stats ── */}
      <section className="mt-6 grid gap-4 md:grid-cols-[auto_1fr] md:items-center">
        <PercentRing
          value={stats.rawPercent}
          safe={isActualAttendanceSafe(stats, threshold)}
          label="This paper"
        />
        <StatsLine stats={stats} threshold={threshold} />
      </section>

      {/* ── Margin Predictor ── */}
      <section className="mt-8">
        <h2 className="font-display text-xl font-semibold mb-3">Margin Predictor</h2>
        <BunkPredictor stats={stats} threshold={threshold} />
      </section>



      {noMore && stats.creditNeeded > 0 ? (
        <p className="mt-4 rounded-[var(--radius-md)] bg-warn-soft px-3 py-2 text-sm text-warn">
          No more classes for this paper. {stats.creditNeeded} credit
          {stats.creditNeeded === 1 ? "" : "s"} must come from the teacher.
        </p>
      ) : null}

      <label className="mt-5 flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={subject.closed}
          onChange={(e) =>
            void mut.setSubjectClosed.mutateAsync({ id: subject.id, closed: e.target.checked })
          }
        />
        No more classes for this subject
      </label>

      {/* ── Schedule ── */}
      <section className="mt-8">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Class schedule</h2>
            <p className="text-sm text-ink-faint">
              {subjectPeriods.length === 0
                ? "No periods added yet."
                : `${subjectPeriods.length} period${subjectPeriods.length === 1 ? "" : "s"} per week`}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPeriodEditing("new")}
            disabled={!active.semester}
          >
            <Plus className="size-4" />
            Period
          </Button>
        </div>

        {subjectPeriods.length === 0 ? (
          <button
            type="button"
            onClick={() => setPeriodEditing("new")}
            disabled={!active.semester}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-[var(--radius-xl)] border-2 border-dashed border-line py-6 text-sm text-ink-faint hover:border-line-strong hover:text-ink-soft disabled:pointer-events-none disabled:opacity-40"
          >
            <Plus className="size-4" />
            Add first period
          </button>
        ) : (
          <ul className="mt-3 space-y-2">
            {WEEKDAYS.filter((d) => byDay.has(d.n)).map((d) => (
              <li key={d.n}>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                  {d.full}
                </p>
                <ul className="space-y-2">
                  {(byDay.get(d.n) ?? []).map((p) => (
                    <li key={p.id}>
                      <Card className="flex items-center justify-between gap-3 p-3">
                        <div className="flex items-center gap-3">
                          <div className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-accent/10 text-accent">
                            <Clock className="size-4" />
                          </div>
                          <div>
                            <p className="text-sm font-medium">
                              Period {p.periodNumber} · {p.startTime}–{p.endTime}
                            </p>
                            <p className="text-xs text-ink-faint">
                              {p.teacherName || subjectTeacherLabel(subject, [])}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0">
                          <button
                            type="button"
                            aria-label="Edit period"
                            className="grid size-10 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-paper"
                            onClick={() => setPeriodEditing(p)}
                          >
                            <Pencil className="size-4" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete period"
                            className="grid size-10 place-items-center rounded-[var(--radius-sm)] text-warn hover:bg-warn-soft"
                            onClick={async () => {
                              if (!confirm("Delete this period? Its attendance marks will be removed.")) return;
                              try {
                                await mut.deletePeriod.mutateAsync(p.id);
                                toast.success("Period removed.");
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : "Could not delete.");
                              }
                            }}
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </Card>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── Teacher credit ── */}
      <section className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-xl font-semibold">Teacher credit</h2>
          <p className="text-sm font-medium text-ink-soft tabular-nums">
            Credit awarded: {totalCreditsAwarded} classes
          </p>
        </div>
        {credits.length === 0 ? (
          <p className="mt-2 text-sm text-ink-faint">None yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {credits.map((c) => (
              <li key={c.id}>
                <Card className="flex items-start justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {c.amount} class{c.amount === 1 ? "" : "es"} ·{" "}
                      {CREDIT_TYPES.find((t) => t.id === c.type)?.label ?? c.type}
                    </p>
                    <p className="text-xs text-ink-faint">
                      {c.grantedOn}
                      {c.teacherName ? ` · ${c.teacherName}` : ""}
                    </p>
                    {c.note ? (
                      <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink-soft">
                        {c.note}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label="Edit credit"
                      className="grid size-9 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-paper"
                      onClick={() => setEditingCredit(c)}
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      type="button"
                      className="px-2 py-1 text-sm text-warn hover:underline"
                      onClick={async () => {
                        if (!confirm("Remove this teacher credit?")) return;
                        try {
                          await mut.deleteCreditGrant.mutateAsync(c.id);
                          toast.success("Credit removed.");
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : "Could not remove credit.");
                        }
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── Calendar attendance ── */}
      <section className="mt-8">
        <h2 className="mb-3 font-display text-xl font-semibold">Attendance calendar</h2>
        <SubjectAttendanceCalendar
          subject={subject}
          periods={groupPeriods}
          activePeriods={subjectPeriods}
          attendance={history}
          routines={active.routines}
          holidays={snapshot.holidays ?? []}
          classesOver={noMore}
        />
      </section>

      {/* ── Attendance history ── */}
      <section className="mt-8">
        <h2 className="font-display text-xl font-semibold">Marked classes</h2>
        {history.length === 0 ? (
          <p className="mt-2 text-sm text-ink-faint">Nothing marked yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {history.slice(0, 40).map((h) => (
              <li key={h.id} className="flex items-center justify-between py-2 text-sm">
                <span className="tabular-nums text-ink-soft">
                  {format(parseISODate(h.date), "EEE d MMM")}
                </span>
                <span
                  className={
                    h.status === "present"
                      ? "text-safe font-medium"
                      : h.status === "absent"
                        ? "text-warn font-medium"
                        : "capitalize text-ink-faint"
                  }
                >
                  {h.status === "cancelled" ? "not held" : h.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── Danger zone ── */}
      <button
        type="button"
        className="mt-10 text-sm text-warn"
        onClick={async () => {
          if (!confirm("Delete this subject and all its marks?")) return;
          await mut.deleteSubject.mutateAsync(subject.id);
          toast.success("Subject removed.");
          void navigate({ to: "/subjects" });
        }}
      >
        Delete subject
      </button>

      {/* ── Dialogs ── */}
      <Dialog open={creditOpen} onOpenChange={setCreditOpen} title="Add teacher credit">
        <p className="mb-3 text-sm text-ink-soft">
          Credit lowers how many classes you still need. It does not change your attendance percentage.
        </p>
        <CreditForm
          key={creditOpen ? `add-${subject.id}` : "closed"}
          subject={subject}
          busy={mut.addCreditGrant.isPending}
          onSubmit={async (data) => {
            try {
              await mut.addCreditGrant.mutateAsync({ subjectId: subject.id, ...data });
              setCreditOpen(false);
              toast.success("Credit added.");
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not add credit.");
            }
          }}
        />
      </Dialog>

      <Dialog
        open={editingCredit !== null}
        onOpenChange={(open) => {
          if (!open) setEditingCredit(null);
        }}
        title="Edit teacher credit"
      >
        <p className="mb-3 text-sm text-ink-soft">
          Credit lowers how many classes you still need. It does not change your attendance percentage.
        </p>
        {editingCredit && (
          <CreditForm
            key={editingCredit.id}
            subject={subject}
            initial={editingCredit}
            busy={mut.updateCreditGrant.isPending}
            onSubmit={async (data) => {
              try {
                await mut.updateCreditGrant.mutateAsync({
                  id: editingCredit.id,
                  subjectId: editingCredit.subjectId,
                  ...data,
                });
                setEditingCredit(null);
                toast.success("Credit updated.");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not update credit.");
              }
            }}
          />
        )}
      </Dialog>

      <EditSubjectDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        subject={subject}
        onDeleted={() => void navigate({ to: "/subjects" })}
      />

      {periodEditing !== null && active.semester ? (
        <PeriodDialog
          period={periodEditing === "new" ? null : periodEditing}
          semesterId={active.semester.id}
          subjectId={subject.id}
          subject={subject}
          subjects={active.subjects}
          allPeriods={active.periods}
          onClose={() => setPeriodEditing(null)}
        />
      ) : null}
    </AppShell>
  );
}

// ── Period dialog (add / edit) ─────────────────────────────────────────────────

function PeriodDialog({
  period,
  semesterId,
  subjectId,
  subject,
  subjects,
  allPeriods,
  onClose,
}: {
  period: Period | null;
  semesterId: string;
  subjectId: string;
  subject: Subject;
  subjects: Subject[];
  allPeriods: Period[];
  onClose: () => void;
}) {
  const mut = useRollbookMutations();
  const [dayOfWeek, setDayOfWeek] = useState(period?.dayOfWeek ?? 1);
  const [periodNumber, setPeriodNumber] = useState(() => {
    if (period) return period.periodNumber;
    const usedOnMon = new Set(
      allPeriods.filter((p) => p.dayOfWeek === 1).map((p) => p.periodNumber),
    );
    for (let n = 1; n <= 12; n++) {
      if (!usedOnMon.has(n)) return n;
    }
    return 1;
  });
  const [startTime, setStartTime] = useState(period?.startTime ?? "09:00");
  const [endTime, setEndTime] = useState(period?.endTime ?? "09:50");
  const [replaceExisting, setReplaceExisting] = useState(false);
  // Prefill teacher: for new periods use the primary teacher for that subject
  const [teacherName, setTeacherName] = useState(
    period ? period.teacherName : (subject.teachers[0] ?? subject.defaultTeacher ?? ""),
  );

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

  // Teacher autocomplete
  const teacherOptions = teacherNamesForSubject(allPeriods, subject);
  const datalistId = `teacher-options-${subjectId}`;

  // "Copy to…" UI state
  const [copying, setCopying] = useState(false);
  type Slot = { dayOfWeek: number; periodNumber: number };
  const [selectedSlots, setSelectedSlots] = useState<Slot[]>([]);
  const [copyDay, setCopyDay] = useState<number>(WEEKDAYS[0].n);
  const [copyPeriodNum, setCopyPeriodNum] = useState(1);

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
      await mut.upsertPeriod.mutateAsync({
        id: period?.id,
        semesterId,
        subjectId,
        dayOfWeek,
        periodNumber,
        startTime,
        endTime,
        teacherName: trimmedTeacher,
        replaceExisting: Boolean(conflictingPeriod && replaceExisting),
      });
      // Append newly typed teacher name to subject's teachers list if not already present
      if (
        trimmedTeacher &&
        !subject.teachers.some((t) => t.toLowerCase() === trimmedTeacher.toLowerCase()) &&
        subject.teachers.length < 10
      ) {
        const nextTeachers = [...subject.teachers, trimmedTeacher];
        await mut.upsertSubject.mutateAsync({
          id: subjectId,
          semesterId,
          name: subject.name,
          code: subject.code,
          teachers: nextTeachers,
          defaultTeacher: nextTeachers[0] ?? null,
          description: subject.description,
        });
      }
      onClose();
      toast.success(period ? "Period updated." : "Period added.");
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
            Pick destination day + period slots. Subject, teacher, and times will
            be copied from the source.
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
      onOpenChange={(o) => { if (!o) onClose(); }}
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
            <Input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
          </Field>
          <Field label="Ends">
            <Input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />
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
                  if (!confirm("Delete this period? Its attendance marks will be removed.")) return;
                  await mut.deletePeriod.mutateAsync(period.id);
                  onClose();
                  toast.success("Period removed.");
                }}
              >
                <Trash2 className="size-4" />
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
              (Boolean(conflictingPeriod) && !replaceExisting)
            }
          >
            {mut.upsertPeriod.isPending ? "Saving…" : period ? "Save changes" : "Add period"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ── Margin Predictor ───────────────────────────────────────────────────────────

function BunkPredictor({ stats, threshold }: { stats: AttendanceStats; threshold: number }) {
  const [offset, setOffset] = useState(0); // negative = miss, positive = attend

  const simulatedPresent = stats.present + (offset > 0 ? offset : 0);
  const simulatedAbsent = stats.absent + (offset < 0 ? Math.abs(offset) : 0);
  const simulated = computeStats(simulatedPresent, simulatedAbsent, stats.teacherCredit, threshold, {
    holiday: stats.holiday,
    cancelled: stats.cancelled,
  });

  const isSafe = simulated.creditNeeded === 0;

  return (
    <Card className="p-4 bg-paper/50">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <p className="text-sm text-ink-soft">Simulate upcoming classes</p>
          <div className="flex items-center gap-3 bg-paper rounded-[var(--radius-sm)] px-2 py-1 border border-line">
            <button
              onClick={() => setOffset((o) => o - 1)}
              className="text-warn hover:opacity-80 font-bold px-2"
              aria-label="Skip a class"
            >
              - Skip
            </button>
            <span className="tabular-nums font-medium min-w-4 text-center">
              {offset > 0 ? `+${offset}` : offset}
            </span>
            <button
              onClick={() => setOffset((o) => o + 1)}
              className="text-safe hover:opacity-80 font-bold px-2"
              aria-label="Attend a class"
            >
              + Attend
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-line border-dashed">
          <div>
            <p className="text-xs text-ink-faint uppercase tracking-wider">Projected %</p>
            <p className={`text-xl font-display font-semibold ${isSafe ? "text-safe" : "text-warn"}`}>
              {simulated.effectivePercent !== null ? simulated.effectivePercent.toFixed(1) : "0.0"}%
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-ink-faint uppercase tracking-wider">Status</p>
            <p className={`text-sm font-medium ${isSafe ? "text-safe" : "text-warn"}`}>
              {isSafe ? "Safe" : `Short by ${simulated.creditNeeded}`}
            </p>
          </div>
        </div>

        {offset !== 0 && (
          <Button variant="ghost" size="sm" onClick={() => setOffset(0)} className="text-xs mt-1 self-start">
            Reset
          </Button>
        )}
      </div>
    </Card>
  );
}
