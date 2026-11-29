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
  const overallPercent =
    overallHeld === 0 ? 0 : Math.round((overallAttended / overallHeld) * 100);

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
    <div className="min-h-screen bg-paper p-4 font-sans text-ink sm:p-8 print:m-0 print:bg-white print:p-0 print:text-black">
      <div className="print:hidden mb-6 flex flex-wrap items-center justify-between gap-3">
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

      <div className="mx-auto max-w-4xl rounded-[var(--radius-xl)] border border-line bg-page p-5 sm:p-10 print:rounded-none print:border-none print:bg-white print:p-0">
        {/* Header */}
        <div className="mb-8 border-b-2 border-ink pb-6 text-center print:border-black">
          <h1 className="font-display text-3xl font-bold uppercase tracking-wider mb-2">
            {profile?.collegeName || "College / University"}
          </h1>
          <h2 className="text-xl font-semibold text-ink-soft print:text-gray-700">
            Attendance Report
          </h2>
          <p className="mt-2 text-sm text-ink-faint print:text-gray-500">
            Generated on{" "}
            {new Date().toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
        </div>

        {/* Student Info */}
        <div className="mb-8 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <p>
              <span className="inline-block w-24 font-semibold">Name:</span>{" "}
              {profile?.studentName || "—"}
            </p>
            <p>
              <span className="inline-block w-24 font-semibold">ID / Roll No:</span>{" "}
              {profile?.studentId || "—"}
            </p>
          </div>
          <div>
            <p>
              <span className="inline-block w-24 font-semibold">Course:</span>{" "}
              {courseName}
            </p>
            <p>
              <span className="inline-block w-24 font-semibold">Semester:</span>{" "}
              {termName}
            </p>
            {profile?.session ? (
              <p>
                <span className="inline-block w-24 font-semibold">Session:</span>{" "}
                {profile.session}
              </p>
            ) : null}
            <p className="mt-1 text-xs text-ink-faint print:text-gray-500">
              Routines included: {termRoutines.map((r) => r.semesterName).join(", ") || "—"}
            </p>
          </div>
        </div>

        {/* Overall Stats */}
        <div className="mb-8 rounded-[var(--radius-md)] border border-line bg-paper p-4 text-center print:border-gray-200 print:bg-gray-50">
          <p className="text-lg">
            Overall Attendance: <span className="text-xl font-bold">{overallPercent}%</span>{" "}
            <span className="ml-2 text-sm text-ink-soft print:text-gray-500">
              ({overallAttended} / {overallHeld} classes)
            </span>
          </p>
          <p className="mt-1 text-xs text-ink-faint print:text-gray-500">
            Required Threshold: {threshold}%
          </p>
        </div>

        {/* Charts */}
        {barData.length > 0 && (
          <div className="mb-8 grid gap-6 md:grid-cols-2 print:break-inside-avoid">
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

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b-2 border-line-strong bg-paper print:border-gray-300 print:bg-gray-100">
                <th className="px-3 py-3 font-semibold sm:px-4">Subject</th>
                <th className="px-3 py-3 font-semibold sm:px-4">Teacher</th>
                <th className="px-2 py-3 text-right font-semibold">Held</th>
                <th className="px-2 py-3 text-right font-semibold">Present</th>
                <th className="px-2 py-3 text-right font-semibold">Absent</th>
                <th className="px-2 py-3 text-right font-semibold">Credits</th>
                <th className="px-3 py-3 text-right font-semibold sm:px-4">Percentage</th>
              </tr>
            </thead>
            <tbody>
              {subjectGroups.map((group) => {
                const primary = group[group.length - 1] ?? group[0];
                const stats = statsForSubjectGroup(snapshot, group, threshold);
                const teacherList = teachersForSubjectGroup(snapshot.periods, group);
                const teachers = teacherList.join("; ") || "—";
                return (
                  <tr
                    key={primary.id}
                    className="border-b border-line print:border-gray-200"
                  >
                    <td className="px-3 py-3 font-medium sm:px-4">{primary.name}</td>
                    <td className="px-3 py-3 text-ink-soft print:text-gray-600 sm:px-4">
                      {teachers}
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums">{stats.hosted}</td>
                    <td className="px-2 py-3 text-right tabular-nums">{stats.present}</td>
                    <td className="px-2 py-3 text-right tabular-nums">{stats.absent}</td>
                    <td className="px-2 py-3 text-right tabular-nums">
                      {stats.teacherCredit}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums sm:px-4">
                      {stats.effectivePercent != null
                        ? `${stats.effectivePercent.toFixed(1)}%`
                        : "—"}
                    </td>
                  </tr>
                );
              })}
              {subjectGroups.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-ink-faint">
                    No subjects found in this semester.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Coursework appendix (optional) */}
        {includeCoursework && (snapshot.submissions ?? []).length > 0 && (
          <div className="mt-10 print:break-inside-avoid">
            <h3 className="mb-3 font-display text-lg font-semibold">
              Assignments &amp; presentations log
            </h3>
            <div className="overflow-x-auto">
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
                        className="border-b border-line print:border-gray-200"
                      >
                        <td className="px-3 py-2 font-medium">{subj?.name ?? "Subject"}</td>
                        <td className="px-3 py-2 text-ink-soft print:text-gray-600">{kind}</td>
                        <td className="px-3 py-2">{sub.topic}</td>
                        <td className="px-3 py-2 tabular-nums text-ink-soft print:text-gray-600">
                          {sub.submittedOn}
                        </td>
                        <td className="px-3 py-2">{st}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Footer Signatures */}
        <div className="mt-20 flex justify-between px-4 sm:px-10">
          <div className="text-center">
            <div className="w-36 border-t border-ink pt-2 sm:w-40 print:border-black">
              Student Signature
            </div>
          </div>
          <div className="text-center">
            <div className="w-36 border-t border-ink pt-2 sm:w-40 print:border-black">
              HOD / Coordinator
            </div>
          </div>
        </div>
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
  const rowH = 30;
  const padLeft = 112;
  const padRight = 50;
  const padTop = 24;
  const padBottom = 16;
  const width = 460;
  const plotW = width - padLeft - padRight;
  const height = padTop + bars.length * rowH + padBottom;
  const threshX = padLeft + (threshold / 100) * plotW;

  return (
    <section className="rounded-[var(--radius-md)] border border-line bg-paper p-4 print:border-gray-200 print:bg-white">
      <h3 className="font-display text-base font-semibold">Subjects vs threshold</h3>
      <p className="mb-2 text-xs text-ink-faint">Actual attendance sorted ascending</p>

      <svg
        role="img"
        aria-label={`Horizontal bar chart comparing ${bars.length} subjects against ${threshold}% attendance target.`}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto"
      >
        <line
          x1={threshX}
          y1={padTop - 8}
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
          fontWeight="600"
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
          const shortName = b.name.length > 14 ? `${b.name.slice(0, 13)}…` : b.name;
          const labelX = Math.max(padLeft + barW, effX ?? padLeft + barW) + 6;

          return (
            <g key={b.id}>
              <text
                x={padLeft - 8}
                y={y + 15}
                textAnchor="end"
                fill="var(--color-ink)"
                fontSize="11"
              >
                {shortName}
              </text>
              <rect
                x={padLeft}
                y={y + 4}
                width={plotW}
                height={14}
                rx={4}
                fill="var(--color-line)"
              />
              {effX !== null && effX > padLeft + barW && (
                <rect
                  x={padLeft + barW}
                  y={y + 6}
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
                  height={14}
                  rx={4}
                  fill={b.colorVar}
                />
              )}
              {effX !== null && (
                <polygon
                  points={`${effX},${y + 4} ${effX + 4},${y + 11} ${effX},${y + 18} ${effX - 4},${y + 11}`}
                  fill="var(--color-accent)"
                />
              )}
              <text
                x={labelX}
                y={y + 15}
                fill={under ? "var(--color-warn)" : "var(--color-ink-soft)"}
                fontSize="11"
                fontWeight={under ? "700" : "500"}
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
  const width = 460;
  const height = 200;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 32;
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
    <section className="rounded-[var(--radius-md)] border border-line bg-paper p-4 print:border-gray-200 print:bg-white">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold">Attendance trend</h3>
          <p className="text-xs text-ink-faint">
            {activePoint
              ? `Week of ${activePoint.label} · ${Math.round(activePoint.percent ?? 0)}%`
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
