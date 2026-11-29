import { createFileRoute } from "@tanstack/react-router";
import { FileDown, Printer } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { buildCsv, type CsvReportRow } from "@/lib/rollbook/csv";
import { SUBMISSION_KINDS, SUBMISSION_STATUSES } from "@/lib/rollbook/days";
import {
  groupSubjectsByOrigin,
  statsForSubjectGroup,
  statsForTerm,
  teachersForSubjectGroup,
} from "@/lib/rollbook/derive";
import { isActualAttendanceSafe } from "@/lib/rollbook/stats";
import { subjectColorIndex, subjectColorVar } from "@/lib/rollbook/subject-color";
import { weeklyTrend } from "@/lib/rollbook/trend";
import { selectActive, useSnapshot } from "@/lib/rollbook/queries";
import type { AttendanceStats, Subject } from "@/lib/rollbook/types";
import { localISODate } from "@/lib/utils";

export const Route = createFileRoute("/report")({
  component: ReportPage,
});

function ReportPage() {
  const snap = useSnapshot();
  const snapshot = snap.data;
  const active = selectActive(snapshot);
  const profile = snapshot?.profile;
  const threshold = profile?.thresholdPercent ?? 75;
  const [trendScope, setTrendScope] = useState<string>("all");
  const [hoveredWeek, setHoveredWeek] = useState<string | null>(null);
  const [includeCoursework, setIncludeCoursework] = useState(true);

  const activeTerm = active.term;
  const termRoutines = useMemo(
    () => (active.routines.length > 0 ? active.routines : active.semester ? [active.semester] : []),
    [active.routines, active.semester],
  );
  const routineSemesterIds = useMemo(
    () => new Set(termRoutines.map((r) => r.id)),
    [termRoutines],
  );

  const subjectGroups = useMemo(
    () =>
      snapshot
        ? Array.from(groupSubjectsByOrigin(snapshot.subjects, routineSemesterIds).values())
        : [],
    [routineSemesterIds, snapshot],
  );

  const barData = useMemo(() => {
    if (!snapshot) return [];
    return subjectGroups
      .map((group) => {
        const primary = group[group.length - 1] ?? group[0];
        const stats = statsForSubjectGroup(snapshot, group, threshold);
        return {
          id: primary.id,
          name: primary.name,
          group,
          stats,
          colorVar: subjectColorVar(subjectColorIndex(primary)),
          pct: stats.rawPercent ?? 0,
        };
      })
      .sort((a, b) => a.pct - b.pct);
  }, [snapshot, subjectGroups, threshold]);

  const trendStart = useMemo(() => {
    const starts = termRoutines
      .map((r) => r.startDate)
      .filter((d): d is string => Boolean(d))
      .sort();
    return starts[0] ?? activeTerm?.startDate ?? localISODate();
  }, [activeTerm?.startDate, termRoutines]);

  const trendPoints = useMemo(() => {
    if (!snapshot) return [];
    const targetSubjectIds =
      trendScope === "all"
        ? new Set(subjectGroups.flat().map((s) => s.id))
        : new Set(
            (subjectGroups.find((g) => (g[g.length - 1] ?? g[0]).id === trendScope) ?? []).map(
              (s) => s.id,
            ),
          );
    const scopedPeriods = snapshot.periods.filter((p) => targetSubjectIds.has(p.subjectId));
    return weeklyTrend(snapshot.attendance, scopedPeriods, trendStart, localISODate());
  }, [snapshot, subjectGroups, trendScope, trendStart]);

  if (snap.isLoading) {
    return (
      <div className="min-h-screen bg-paper p-6">
        <div className="mx-auto max-w-4xl space-y-4">
          <Skeleton className="h-10 w-56" />
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-56 rounded-[var(--radius-xl)]" />
            <Skeleton className="h-56 rounded-[var(--radius-xl)]" />
          </div>
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      </div>
    );
  }

  if (!snapshot || !active.semester) {
    return (
      <div className="p-8 text-center text-ink-soft">
        <p>No active semester data found.</p>
      </div>
    );
  }

  const termName = activeTerm?.name ?? active.semester.semesterName;
  const courseName = termRoutines[0]?.courseName ?? active.semester.courseName;
  const overallStats = statsForTerm(snapshot, activeTerm?.id ?? active.semester.termId, threshold);
  const overallAttended = overallStats.present;
  const overallHeld = overallStats.hosted;
  const overallAbsent = overallStats.absent;
  const overallCredits = overallStats.teacherCredit;
  const overallPercent =
    overallHeld === 0 ? 0 : Math.round((overallAttended / overallHeld) * 100);
  const overallEffectivePercent =
    overallStats.effectivePercent != null ? Math.round(overallStats.effectivePercent) : 0;
  const safeSubjectsCount = barData.filter(
    (b) => b.stats.hosted > 0 && isActualAttendanceSafe(b.stats, threshold),
  ).length;
  const activeSubjectsCount = barData.filter((b) => b.stats.hosted > 0).length;
  const belowSubjectsCount = activeSubjectsCount - safeSubjectsCount;

  function exportCsv() {
    try {
      const rows: CsvReportRow[] = subjectGroups.map((group) => {
        const primary = group[group.length - 1] ?? group[0];
        const st = statsForSubjectGroup(snapshot!, group, threshold);
        const teachers = teachersForSubjectGroup(snapshot!.periods, group).join("; ");
        const code = group.find((s) => s.code)?.code ?? null;
        return {
          name: primary.name,
          code,
          teachers,
          held: st.hosted,
          present: st.present,
          absent: st.absent,
          holiday: st.holiday,
          cancelled: st.cancelled,
          teacherCredit: st.teacherCredit,
          rawPercent: st.rawPercent,
          effectivePercent: st.effectivePercent,
          creditNeeded: st.creditNeeded,
        };
      });

      const csv = buildCsv(rows);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `rollbook-report-${localISODate()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not export CSV.");
    }
  }

  return (
    <div className="min-h-screen bg-paper p-4 font-sans text-ink sm:p-8 print:m-0 print:min-h-0 print:bg-white print:p-0 print:text-gray-900">
      <div className="print:hidden mx-auto mb-6 flex max-w-4xl flex-wrap items-center justify-between gap-3">
        {(snapshot.submissions ?? []).length > 0 ? (
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-ink-soft">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={includeCoursework}
              onChange={(e) => setIncludeCoursework(e.target.checked)}
            />
            Include coursework log ({(snapshot.submissions ?? []).length})
          </label>
        ) : (
          <span />
        )}
        <div className="flex gap-3">
          <Button variant="outline" onClick={() => exportCsv()} className="gap-2">
            <FileDown className="size-4" />
            Export CSV
          </Button>
          <Button onClick={() => window.print()} className="gap-2">
            <Printer className="size-4" />
            Print PDF
          </Button>
        </div>
      </div>

      <div className="mx-auto max-w-4xl rounded-[var(--radius-xl)] border border-line bg-page p-5 sm:p-10 print:max-w-none print:rounded-none print:border-none print:bg-white print:p-0">
        {/* Official Institutional Header */}
        <header className="mb-6 border-b-2 border-ink pb-4 text-center print:mb-4 print:border-gray-900 print:pb-3">
          <h1 className="font-display text-2xl font-bold uppercase tracking-wider sm:text-3xl print:text-2xl print:text-gray-900">
            {profile?.collegeName || "College / University"}
          </h1>
          <p className="mt-1 text-sm font-semibold uppercase tracking-[0.18em] text-ink-soft print:text-gray-700">
            Official Attendance Report
          </p>
          <p className="mt-1 text-xs text-ink-faint print:text-gray-500">
            Generated on{" "}
            {new Date().toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
        </header>

        {/* Student & Academic Metadata */}
        <section className="mb-5 rounded-[var(--radius-md)] border border-line bg-paper/60 p-4 text-sm print:mb-4 print:rounded-md print:border-gray-300 print:bg-gray-50 print:p-3 print:text-xs">
          <div className="grid gap-y-1.5 gap-x-6 sm:grid-cols-2 print:grid-cols-2">
            <p className="flex gap-2">
              <span className="w-28 shrink-0 font-semibold text-ink-soft print:text-gray-600">
                Student Name:
              </span>
              <span className="font-semibold text-ink print:text-gray-900">
                {profile?.studentName || "—"}
              </span>
            </p>
            <p className="flex gap-2">
              <span className="w-28 shrink-0 font-semibold text-ink-soft print:text-gray-600">
                Course:
              </span>
              <span className="font-medium text-ink print:text-gray-900">{courseName}</span>
            </p>
            <p className="flex gap-2">
              <span className="w-28 shrink-0 font-semibold text-ink-soft print:text-gray-600">
                ID / Roll No:
              </span>
              <span className="tabular-nums font-medium text-ink print:text-gray-900">
                {profile?.studentId || "—"}
              </span>
            </p>
            <p className="flex gap-2">
              <span className="w-28 shrink-0 font-semibold text-ink-soft print:text-gray-600">
                Semester:
              </span>
              <span className="font-medium text-ink print:text-gray-900">
                {termName}
                {profile?.session ? ` (${profile.session})` : ""}
              </span>
            </p>
            <p className="flex gap-2 sm:col-span-2 print:col-span-2">
              <span className="w-28 shrink-0 font-semibold text-ink-soft print:text-gray-600">
                Routines:
              </span>
              <span className="text-ink-soft print:text-gray-700">
                {termRoutines.map((r) => r.semesterName).join(" · ") || "—"}
              </span>
            </p>
          </div>
        </section>

        {/* Summary KPI Strip */}
        <section className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 print:mb-4 print:grid-cols-4 print:gap-2.5">
          <div className="rounded-[var(--radius-md)] border border-line bg-paper p-3 print:rounded-md print:border-gray-300 print:bg-white print:p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint print:text-gray-500">
              Actual Attendance
            </p>
            <p className="mt-1 flex items-baseline gap-1.5">
              <span
                className={`text-xl font-bold tabular-nums print:text-lg ${
                  overallHeld === 0 || isActualAttendanceSafe(overallStats, threshold)
                    ? "text-safe print:text-emerald-700"
                    : "text-warn print:text-red-700"
                }`}
              >
                {overallPercent}%
              </span>
              <span className="text-xs tabular-nums text-ink-soft print:text-gray-600">
                ({overallAttended}/{overallHeld})
              </span>
            </p>
          </div>

          <div className="rounded-[var(--radius-md)] border border-line bg-paper p-3 print:rounded-md print:border-gray-300 print:bg-white print:p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint print:text-gray-500">
              Effective (w/ Credit)
            </p>
            <p className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-bold tabular-nums text-ink print:text-lg print:text-gray-900">
                {overallHeld === 0 ? "—" : `${overallEffectivePercent}%`}
              </span>
              <span className="text-xs tabular-nums text-ink-soft print:text-gray-600">
                (+{overallCredits} credits)
              </span>
            </p>
          </div>

          <div className="rounded-[var(--radius-md)] border border-line bg-paper p-3 print:rounded-md print:border-gray-300 print:bg-white print:p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint print:text-gray-500">
              Required Threshold
            </p>
            <p className="mt-1 text-xl font-bold tabular-nums text-ink print:text-lg print:text-gray-900">
              {threshold}%
            </p>
          </div>

          <div className="rounded-[var(--radius-md)] border border-line bg-paper p-3 print:rounded-md print:border-gray-300 print:bg-white print:p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint print:text-gray-500">
              Subject Standing
            </p>
            <p className="mt-1 text-sm font-semibold tabular-nums text-ink print:text-gray-900">
              {activeSubjectsCount === 0
                ? "No classes held"
                : belowSubjectsCount === 0
                  ? `All ${safeSubjectsCount} safe`
                  : `${safeSubjectsCount} safe · ${belowSubjectsCount} below`}
            </p>
          </div>
        </section>

        {/* Primary Subject-wise Attendance Statement */}
        <section className="mb-8 print:mb-5">
          <div className="mb-2.5 flex items-baseline justify-between gap-2">
            <h3 className="font-display text-base font-semibold print:text-sm print:uppercase print:tracking-wide print:text-gray-900">
              Subject-wise Attendance Statement
            </h3>
            <span className="text-xs text-ink-faint print:text-gray-500">
              {subjectGroups.length} {subjectGroups.length === 1 ? "subject" : "subjects"}
            </span>
          </div>
          <div className="overflow-x-auto rounded-[var(--radius-md)] border border-line print:overflow-visible print:rounded-md print:border-gray-300">
            <table className="w-full border-collapse text-left text-sm print:text-xs">
              <thead>
                <tr className="border-b-2 border-line-strong bg-paper print:border-gray-300 print:bg-gray-100">
                  <th className="px-3 py-2.5 font-semibold print:px-2.5 print:py-2">Subject</th>
                  <th className="px-3 py-2.5 font-semibold print:px-2.5 print:py-2">Faculty</th>
                  <th className="px-2 py-2.5 text-right font-semibold print:py-2">Held</th>
                  <th className="px-2 py-2.5 text-right font-semibold print:py-2">Present</th>
                  <th className="px-2 py-2.5 text-right font-semibold print:py-2">Absent</th>
                  <th className="px-2 py-2.5 text-right font-semibold print:py-2">Credits</th>
                  <th className="px-2 py-2.5 text-right font-semibold print:py-2">Actual %</th>
                  <th className="px-3 py-2.5 text-right font-semibold print:px-2.5 print:py-2">
                    Effective %
                  </th>
                </tr>
              </thead>
              <tbody>
                {subjectGroups.map((group) => {
                  const primary = group[group.length - 1] ?? group[0];
                  const stats = statsForSubjectGroup(snapshot, group, threshold);
                  const teacherList = teachersForSubjectGroup(snapshot.periods, group);
                  const teachers = teacherList.join("; ") || "—";
                  const actualUnder =
                    stats.hosted > 0 && !isActualAttendanceSafe(stats, threshold);
                  return (
                    <tr
                      key={primary.id}
                      className="border-b border-line last:border-b-0 print:border-gray-200"
                    >
                      <td className="px-3 py-2.5 font-medium print:px-2.5 print:py-1.5">
                        {primary.name}
                      </td>
                      <td className="px-3 py-2.5 text-ink-soft print:px-2.5 print:py-1.5 print:text-gray-600">
                        {teachers}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums print:py-1.5">
                        {stats.hosted}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums print:py-1.5">
                        {stats.present}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums print:py-1.5">
                        {stats.absent}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums print:py-1.5">
                        {stats.teacherCredit}
                      </td>
                      <td
                        className={`px-2 py-2.5 text-right font-semibold tabular-nums print:py-1.5 ${
                          actualUnder
                            ? "text-warn print:text-red-700"
                            : "text-ink print:text-gray-900"
                        }`}
                      >
                        {stats.rawPercent != null ? `${stats.rawPercent.toFixed(1)}%` : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums print:px-2.5 print:py-1.5">
                        {stats.effectivePercent != null
                          ? `${stats.effectivePercent.toFixed(1)}%`
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
                {subjectGroups.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-ink-faint">
                      No subjects found in this semester.
                    </td>
                  </tr>
                )}
              </tbody>
              {subjectGroups.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-line-strong bg-paper font-semibold print:border-gray-300 print:bg-gray-100">
                    <td className="px-3 py-2.5 print:px-2.5 print:py-2" colSpan={2}>
                      Total / Overall
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums print:py-2">
                      {overallHeld}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums print:py-2">
                      {overallAttended}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums print:py-2">
                      {overallAbsent}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums print:py-2">
                      {overallCredits}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums print:py-2">
                      {overallHeld > 0 ? `${((overallAttended / overallHeld) * 100).toFixed(1)}%` : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums print:px-2.5 print:py-2">
                      {overallStats.effectivePercent != null
                        ? `${overallStats.effectivePercent.toFixed(1)}%`
                        : "—"}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>

        {/* Visual Analytics Charts (never force both together across pages so Page 1 stays dense) */}
        {barData.length > 0 && (
          <div className="mb-8 grid gap-6 lg:grid-cols-2 print:mb-5 print:grid-cols-1 print:gap-4">
            <SubjectsThresholdChart bars={barData} threshold={threshold} />
            <AttendanceTrendChart
              points={trendPoints}
              threshold={threshold}
              subjectGroups={subjectGroups}
              trendScope={trendScope}
              onTrendScopeChange={setTrendScope}
              hoveredWeek={hoveredWeek}
              onHoverWeek={setHoveredWeek}
            />
          </div>
        )}

        {/* Coursework appendix (optional) */}
        {includeCoursework && (snapshot.submissions ?? []).length > 0 && (
          <section className="mt-6 print:mt-4 print:break-inside-avoid">
            <div className="mb-2.5 flex items-baseline justify-between gap-2">
              <h3 className="font-display text-base font-semibold print:text-sm print:uppercase print:tracking-wide print:text-gray-900">
                Assignments &amp; Presentations Log
              </h3>
              <span className="text-xs text-ink-faint print:text-gray-500">
                {(snapshot.submissions ?? []).length} entries
              </span>
            </div>
            <div className="overflow-x-auto rounded-[var(--radius-md)] border border-line print:overflow-visible print:rounded-md print:border-gray-300">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b-2 border-line-strong bg-paper print:border-gray-300 print:bg-gray-100">
                    <th className="px-3 py-2 font-semibold">Subject</th>
                    <th className="px-3 py-2 font-semibold">Type</th>
                    <th className="px-3 py-2 font-semibold">Topic</th>
                    <th className="px-3 py-2 font-semibold">Date</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(snapshot.submissions ?? []).map((sub) => {
                    const subj = snapshot.subjects.find((s) => s.id === sub.subjectId);
                    const kind =
                      SUBMISSION_KINDS.find((k) => k.id === sub.kind)?.label ?? sub.kind;
                    const st =
                      SUBMISSION_STATUSES.find((s) => s.id === sub.status)?.label ??
                      sub.status ??
                      "Submitted";
                    return (
                      <tr
                        key={sub.id}
                        className="border-b border-line last:border-b-0 print:border-gray-200"
                      >
                        <td className="px-3 py-1.5 font-medium">{subj?.name ?? "Subject"}</td>
                        <td className="px-3 py-1.5 text-ink-soft print:text-gray-600">{kind}</td>
                        <td className="px-3 py-1.5">{sub.topic}</td>
                        <td className="px-3 py-1.5 tabular-nums text-ink-soft print:text-gray-600">
                          {sub.submittedOn}
                        </td>
                        <td className="px-3 py-1.5">{st}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Official Verification & Signatures Footer */}
        <footer className="mt-14 flex items-end justify-between gap-6 pt-4 print:mt-10 print:break-inside-avoid">
          <div className="text-center">
            <div className="w-44 border-t border-ink pt-1.5 text-xs font-medium print:border-gray-800 print:text-gray-800">
              Student Signature
            </div>
          </div>
          <div className="hidden text-center text-[11px] text-ink-faint sm:block print:block print:text-gray-500">
            Date: ________________
          </div>
          <div className="text-center">
            <div className="w-44 border-t border-ink pt-1.5 text-xs font-medium print:border-gray-800 print:text-gray-800">
              HOD / Coordinator
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

function SubjectsThresholdChart({
  bars,
  threshold,
}: {
  bars: {
    id: string;
    name: string;
    stats: AttendanceStats;
    colorVar: string;
    pct: number;
  }[];
  threshold: number;
}) {
  const rowH = 26;
  const padLeft = 166;
  const padRight = 56;
  const padTop = 22;
  const padBottom = 10;
  const width = 540;
  const plotW = width - padLeft - padRight;
  const height = padTop + bars.length * rowH + padBottom;
  const threshX = padLeft + (threshold / 100) * plotW;

  return (
    <section className="rounded-[var(--radius-md)] border border-line bg-paper p-4 print:break-inside-avoid print:border-gray-300 print:bg-white print:p-3.5">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold print:text-gray-900">
            Subjects vs threshold
          </h3>
          <p className="text-xs text-ink-faint print:text-gray-500">
            Actual attendance sorted ascending
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-soft print:text-gray-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-3.5 rounded-xs bg-accent" aria-hidden />
            Actual %
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="text-accent font-bold leading-none" aria-hidden>
              ◆
            </span>
            With credit
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-3.5 border-t-2 border-dashed border-warn"
              aria-hidden
            />
            {threshold}% target
          </span>
        </div>
      </div>

      <svg
        role="img"
        aria-label={`Horizontal bar chart comparing ${bars.length} subjects against ${threshold}% attendance target.`}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto"
      >
        <line
          x1={threshX}
          y1={padTop - 4}
          x2={threshX}
          y2={height - padBottom}
          stroke="var(--color-warn)"
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />
        <text
          x={threshX}
          y={12}
          textAnchor="middle"
          fill="var(--color-warn)"
          fontSize="10"
          fontWeight="700"
        >
          {threshold}%
        </text>

        {bars.map((b, i) => {
          const y = padTop + i * rowH;
          const barW = b.stats.hosted > 0 ? Math.max(2, (Math.min(100, b.pct) / 100) * plotW) : 0;
          const effPct = b.stats.effectivePercent ?? b.pct;
          const effX =
            b.stats.hosted > 0 && b.stats.teacherCredit > 0
              ? padLeft + (Math.min(100, effPct) / 100) * plotW
              : null;
          const under = b.stats.hosted > 0 && !isActualAttendanceSafe(b.stats, threshold);
          const shortName = b.name.length > 24 ? `${b.name.slice(0, 23)}…` : b.name;
          const labelX = Math.max(padLeft + barW, effX ?? padLeft + barW) + 6;

          return (
            <g key={b.id}>
              <text
                x={padLeft - 8}
                y={y + 14}
                textAnchor="end"
                fill="var(--color-ink)"
                fontSize="11"
                fontWeight="500"
              >
                {shortName}
              </text>
              <rect
                x={padLeft}
                y={y + 4}
                width={plotW}
                height={13}
                rx={3.5}
                fill="var(--color-line)"
              />
              {effX !== null && effX > padLeft + barW && (
                <rect
                  x={padLeft + barW}
                  y={y + 5.5}
                  width={effX - (padLeft + barW)}
                  height={10}
                  rx={3}
                  fill={b.colorVar}
                  fillOpacity={0.28}
                />
              )}
              {barW > 0 && (
                <rect
                  x={padLeft}
                  y={y + 4}
                  width={barW}
                  height={13}
                  rx={3.5}
                  fill={b.colorVar}
                />
              )}
              {effX !== null && (
                <polygon
                  points={`${effX},${y + 3.5} ${effX + 4},${y + 10.5} ${effX},${y + 17.5} ${effX - 4},${y + 10.5}`}
                  fill="var(--color-accent)"
                />
              )}
              <text
                x={labelX}
                y={y + 14}
                fill={under ? "var(--color-warn)" : "var(--color-ink-soft)"}
                fontSize="11"
                fontWeight={under ? "700" : "600"}
              >
                {b.stats.hosted > 0 ? `${Math.round(b.pct)}%${under ? " !" : ""}` : "—"}
              </text>
            </g>
          );
        })}
      </svg>

      <table className="sr-only">
        <caption>Subjects vs threshold attendance data</caption>
        <thead>
          <tr>
            <th>Subject</th>
            <th>Actual %</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((b) => (
            <tr key={b.id}>
              <td>{b.name}</td>
              <td>{b.stats.hosted > 0 ? `${Math.round(b.pct)}%` : "No classes"}</td>
              <td>
                {b.stats.hosted === 0
                  ? "No classes"
                  : isActualAttendanceSafe(b.stats, threshold)
                    ? "Safe"
                    : "Under threshold"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function AttendanceTrendChart({
  points,
  threshold,
  subjectGroups,
  trendScope,
  onTrendScopeChange,
  hoveredWeek,
  onHoverWeek,
}: {
  points: ReturnType<typeof weeklyTrend>;
  threshold: number;
  subjectGroups: Subject[][];
  trendScope: string;
  onTrendScopeChange: (scope: string) => void;
  hoveredWeek: string | null;
  onHoverWeek: (weekStart: string | null) => void;
}) {
  const validPoints = points.filter((p) => p.percent !== null);
  const width = 540;
  const height = 175;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const toX = (idx: number, total: number) =>
    total <= 1 ? padLeft + plotW / 2 : padLeft + (idx / (total - 1)) * plotW;
  const toY = (pct: number) => padTop + ((100 - pct) / 100) * plotH;
  const threshY = toY(threshold);

  const polyline = validPoints
    .map((p, idx) => `${toX(idx, validPoints.length)},${toY(p.percent ?? 0)}`)
    .join(" ");

  const activePoint =
    validPoints.find((p) => p.weekStart === hoveredWeek) ??
    validPoints[validPoints.length - 1] ??
    null;

  return (
    <section className="rounded-[var(--radius-md)] border border-line bg-paper p-4 print:break-inside-avoid print:border-gray-300 print:bg-white print:p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold print:text-gray-900">
            Attendance trend
          </h3>
          <p className="text-xs text-ink-faint print:text-gray-500">
            {activePoint
              ? `Week of ${activePoint.label} · ${Math.round(activePoint.percent ?? 0)}% cumulative`
              : "No weekly data yet"}
          </p>
        </div>
        <Select
          aria-label="Filter trend by subject"
          value={trendScope}
          onChange={(e) => onTrendScopeChange(e.target.value)}
          className="h-9 w-auto max-w-[180px] text-xs print:hidden"
        >
          <option value="all">All subjects</option>
          {subjectGroups.map((g) => {
            const p = g[g.length - 1] ?? g[0];
            return (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            );
          })}
        </Select>
      </div>

      {validPoints.length === 0 ? (
        <p className="py-12 text-center text-xs text-ink-faint">
          Mark classes to plot weekly attendance trend.
        </p>
      ) : (
        <svg
          role="img"
          aria-label={`Line chart of cumulative weekly attendance compared against ${threshold}% target.`}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto"
        >
          {[0, 50, 100].map((tick) => (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={toY(tick)}
                x2={width - padRight}
                y2={toY(tick)}
                stroke="var(--color-line)"
                strokeWidth={1}
              />
              <text
                x={padLeft - 6}
                y={toY(tick) + 3}
                textAnchor="end"
                fill="var(--color-ink-faint)"
                fontSize="10"
              >
                {tick}%
              </text>
            </g>
          ))}

          <line
            x1={padLeft}
            y1={threshY}
            x2={width - padRight}
            y2={threshY}
            stroke="var(--color-warn)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
          <text
            x={width - padRight}
            y={threshY - 4}
            textAnchor="end"
            fill="var(--color-warn)"
            fontSize="9.5"
            fontWeight="700"
          >
            {threshold}% target
          </text>

          {validPoints.length > 1 && (
            <polyline
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polyline}
            />
          )}

          {validPoints.map((pt, idx) => {
            const cx = toX(idx, validPoints.length);
            const cy = toY(pt.percent ?? 0);
            const selected = activePoint?.weekStart === pt.weekStart;
            const showLabel =
              idx === 0 ||
              idx === validPoints.length - 1 ||
              idx % Math.max(1, Math.ceil(validPoints.length / 4)) === 0;

            return (
              <g key={pt.weekStart}>
                {showLabel && (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    fill="var(--color-ink-faint)"
                    fontSize="10"
                  >
                    {pt.label}
                  </text>
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={selected ? 5.5 : 4}
                  fill="var(--color-accent)"
                  stroke="var(--color-page)"
                  strokeWidth={2}
                  tabIndex={0}
                  role="button"
                  aria-label={`Week of ${pt.label} · ${Math.round(pt.percent ?? 0)}%`}
                  onMouseEnter={() => onHoverWeek(pt.weekStart)}
                  onFocus={() => onHoverWeek(pt.weekStart)}
                  onClick={() => onHoverWeek(pt.weekStart)}
                />
              </g>
            );
          })}
        </svg>
      )}

      <table className="sr-only">
        <caption>Cumulative weekly attendance trend data</caption>
        <thead>
          <tr>
            <th>Week starting</th>
            <th>Cumulative %</th>
          </tr>
        </thead>
        <tbody>
          {validPoints.map((pt) => (
            <tr key={pt.weekStart}>
              <td>{pt.label}</td>
              <td>{pt.percent}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
