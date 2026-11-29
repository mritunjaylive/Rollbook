import { isActualAttendanceSafe } from "@/lib/rollbook/stats";
import type { AttendanceStats } from "@/lib/rollbook/types";
import { cn, formatPercent } from "@/lib/utils";

export function StatsLine({
  stats,
  compact,
  threshold,
}: {
  stats: AttendanceStats;
  compact?: boolean;
  threshold?: number;
}) {
  const effectiveThreshold = threshold ?? 75;
  const actualSafe = isActualAttendanceSafe(stats, effectiveThreshold);
  const atRisk = stats.creditNeeded > 0;
  const clampedThreshold =
    threshold !== undefined ? Math.min(99, Math.max(1, threshold)) : null;

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p
          className={cn(
            "font-display tabular-nums tracking-tight",
            compact ? "text-2xl" : "text-3xl",
            stats.hosted === 0
              ? "text-ink-faint"
              : actualSafe
                ? "text-safe"
                : "text-warn",
          )}
        >
          {formatPercent(stats.rawPercent, stats.rawPercent && stats.rawPercent % 1 ? 1 : 0)}
        </p>
        <p className="text-sm text-ink-soft tabular-nums">
          {stats.present}/{stats.hosted} present
          {stats.teacherCredit > 0 ? ` · +${stats.teacherCredit} credit` : ""}
        </p>
      </div>
      {stats.hosted > 0 ? (
        <div className={cn("relative", clampedThreshold !== null && "pt-3.5")}>
          {clampedThreshold !== null && (
            <span
              aria-hidden
              style={{ left: `${clampedThreshold}%` }}
              className="pointer-events-none absolute top-0 -translate-x-1/2 text-[10px] font-semibold leading-none tabular-nums text-ink-faint"
            >
              {clampedThreshold}%
            </span>
          )}
          <div className="relative h-2 overflow-visible rounded-full bg-line">
            <div
              className={cn("h-full rounded-full", actualSafe ? "bg-safe" : "bg-warn")}
              style={{ width: `${Math.min(100, stats.rawPercent ?? 0)}%` }}
            />
            {clampedThreshold !== null && (
              <span
                aria-hidden
                style={{ left: `${clampedThreshold}%` }}
                className="pointer-events-none absolute -top-0.5 -bottom-0.5 w-[2px] -translate-x-1/2 rounded-full bg-ink ring-1 ring-page"
              />
            )}
          </div>
        </div>
      ) : (
        <p className="text-sm text-ink-faint">No hosted classes counted yet.</p>
      )}
      {atRisk ? (
        <p className="text-sm text-warn">
          Credit {stats.creditNeeded}
          {stats.attendToClear > 0
            ? ` · ${stats.attendToClear} more presents would also clear this`
            : ""}
        </p>
      ) : stats.hosted > 0 ? (
        <p className="text-sm text-safe">
          Safe
          {stats.bunkable > 0 ? ` · ${stats.bunkable} bunkable` : ""}
          {stats.teacherCredit > 0
            ? ` · effective ${formatPercent(stats.effectivePercent, 0)}`
            : ""}
        </p>
      ) : null}
    </div>
  );
}
