import { useEffect, useMemo, useRef, useState } from "react";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Card } from "@/components/ui/card";
import { buildHeatmap, type HeatmapCell } from "@/lib/rollbook/heatmap";
import type { AttendanceEntry, Period } from "@/lib/rollbook/types";
import { cn } from "@/lib/utils";

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function SubjectHeatmap({
  periods,
  attendance,
  startDate,
  endDate,
}: {
  periods: Period[];
  attendance: AttendanceEntry[];
  startDate: string;
  endDate: string;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [selectedCell, setSelectedCell] = useState<HeatmapCell | null>(null);

  const weeks = useMemo(
    () => buildHeatmap(periods, attendance, startDate, endDate),
    [periods, attendance, startDate, endDate],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
  }, [weeks.length]);

  if (weeks.length === 0) {
    return (
      <p className="mt-2 text-sm text-ink-faint">
        No weekly history to show yet.
      </p>
    );
  }

  return (
    <>
      <Card className="p-4">
        <div className="flex gap-2">
          {/* Fixed Mon-Sat day labels */}
          <div className="flex shrink-0 flex-col gap-1 pt-5 text-[10px] font-semibold text-ink-faint">
            {DAY_LABELS.map((d) => (
              <span key={d} className="flex h-5 items-center leading-none">
                {d}
              </span>
            ))}
          </div>

          {/* Scrollable weeks grid */}
          <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto pb-1">
            <div className="inline-flex gap-1">
              {weeks.map((week) => (
                <div key={week.weekStart} className="flex flex-col gap-1">
                  <span className="h-4 text-[10px] font-semibold leading-none text-ink-faint">
                    {week.monthLabel ?? ""}
                  </span>
                  {week.cells.map((cell) => {
                    const glyph =
                      cell.status === "present"
                        ? "✓"
                        : cell.status === "absent"
                          ? "✕"
                          : cell.status === "mixed"
                            ? "!"
                            : cell.status === "skipped"
                              ? "–"
                              : "";
                    return (
                      <button
                        key={cell.date}
                        type="button"
                        aria-label={cell.label}
                        title={cell.label}
                        onClick={() => setSelectedCell(cell)}
                        className={cn(
                          "flex size-5 items-center justify-center rounded-[4px] text-[10px] font-bold leading-none transition-transform hover:scale-105",
                          cell.status === "present" && "bg-safe text-accent-fg",
                          cell.status === "absent" && "bg-warn text-accent-fg",
                          cell.status === "mixed" && "bg-amber text-accent-fg",
                          cell.status === "skipped" && "bg-line-strong text-ink-soft",
                          cell.status === "none" && "border border-line bg-transparent text-transparent",
                        )}
                      >
                        {glyph}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-ink-faint">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex size-3.5 items-center justify-center rounded-[3px] bg-safe text-[9px] font-bold text-accent-fg">
              ✓
            </span>
            Present
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex size-3.5 items-center justify-center rounded-[3px] bg-warn text-[9px] font-bold text-accent-fg">
              ✕
            </span>
            Absent
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex size-3.5 items-center justify-center rounded-[3px] bg-line-strong text-[9px] font-bold text-ink-soft">
              –
            </span>
            Holiday / Not held
          </span>
        </div>
      </Card>

      <BottomSheet
        open={selectedCell !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedCell(null);
        }}
        title={selectedCell ? selectedCell.date : "Class details"}
      >
        {selectedCell && (
          <div className="space-y-2 text-sm">
            {selectedCell.details.length === 0 ? (
              <p className="text-ink-soft">{selectedCell.label}</p>
            ) : (
              <ul className="space-y-2">
                {selectedCell.details.map((d, idx) => (
                  <li
                    key={`${d.periodNumber}-${idx}`}
                    className="flex items-center justify-between rounded-[var(--radius-md)] border border-line bg-paper px-3 py-2"
                  >
                    <span>
                      Period {d.periodNumber} · {d.startTime}–{d.endTime}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-semibold capitalize",
                        d.status === "present"
                          ? "bg-safe-soft text-safe"
                          : d.status === "absent"
                            ? "bg-warn-soft text-warn"
                            : "bg-line text-ink-soft",
                      )}
                    >
                      {d.status === "cancelled" ? "Not held" : d.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </BottomSheet>
    </>
  );
}
