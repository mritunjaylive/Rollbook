import { useNavigate } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  FileBarChart2,
  Search,
  Settings,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { subjectColorIndex, subjectColorVar } from "@/lib/rollbook/subject-color";
import type { Subject } from "@/lib/rollbook/types";

const ROUTES = [
  { to: "/" as const, label: "Today", hint: "Daily marking", icon: CalendarCheck },
  { to: "/timetable" as const, label: "Routine", hint: "Weekly schedule", icon: CalendarRange },
  { to: "/subjects" as const, label: "Subjects", hint: "All papers", icon: BookOpen },
  { to: "/calendar" as const, label: "Calendar", hint: "Monthly log", icon: CalendarDays },
  { to: "/report" as const, label: "Report", hint: "Charts & PDF", icon: FileBarChart2 },
  { to: "/settings" as const, label: "Settings", hint: "Profile, semesters & backup", icon: Settings },
];

export function QuickJumpButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Quick search (Ctrl+K)"
      title="Quick jump (Ctrl+K or /)"
      onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-line/50 hover:text-ink"
    >
      <Search className="size-4" aria-hidden />
    </button>
  );
}

export function QuickJump({
  subjects,
  open,
  onOpenChange,
}: {
  subjects: Subject[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
        return;
      }
      if (!isInput && e.key === "/" && !open) {
        e.preventDefault();
        onOpenChange(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const q = query.trim().toLowerCase();

  const matchingRoutes = useMemo(
    () =>
      ROUTES.filter(
        (r) =>
          !q ||
          r.label.toLowerCase().includes(q) ||
          r.hint.toLowerCase().includes(q),
      ),
    [q],
  );

  const matchingSubjects = useMemo(
    () =>
      subjects.filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          (s.code && s.code.toLowerCase().includes(q)),
      ),
    [q, subjects],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Quick jump">
      <div className="space-y-3">
        <Input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search subjects, codes, or pages…"
          aria-label="Search subjects and pages"
        />

        {matchingSubjects.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Subjects
            </p>
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {matchingSubjects.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      void navigate({ to: "/subjects/$subjectId", params: { subjectId: s.id } });
                    }}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm hover:bg-paper"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: subjectColorVar(subjectColorIndex(s)) }}
                      />
                      <span className="truncate font-medium">{s.name}</span>
                    </span>
                    {s.code && (
                      <span className="shrink-0 font-mono text-xs text-ink-faint">{s.code}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {matchingRoutes.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Pages
            </p>
            <ul className="space-y-1">
              {matchingRoutes.map((r) => (
                <li key={r.to}>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      void navigate({ to: r.to });
                    }}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm hover:bg-paper"
                  >
                    <span className="flex items-center gap-2.5">
                      <r.icon className="size-4 text-ink-soft" aria-hidden />
                      <span className="font-medium">{r.label}</span>
                    </span>
                    <span className="text-xs text-ink-faint">{r.hint}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {matchingSubjects.length === 0 && matchingRoutes.length === 0 && (
          <p className="py-4 text-center text-sm text-ink-faint">No matching subjects or pages.</p>
        )}
      </div>
    </Dialog>
  );
}
