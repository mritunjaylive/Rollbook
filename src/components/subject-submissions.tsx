import { format } from "date-fns";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { SUBMISSION_KINDS, SUBMISSION_STATUSES } from "@/lib/rollbook/days";
import { useRollbookMutations } from "@/lib/rollbook/queries";
import type {
  SubjectSubmission,
  SubmissionKind,
  SubmissionStatus,
} from "@/lib/rollbook/types";
import { cn, localISODate, parseISODate } from "@/lib/utils";

function kindLabel(kind: SubmissionKind) {
  return SUBMISSION_KINDS.find((k) => k.id === kind)?.label ?? kind;
}

const STATUS_META: Record<SubmissionStatus, { label: string; className: string }> = {
  pending: { label: "Pending", className: "bg-amber/15 text-amber" },
  submitted: { label: "Submitted", className: "bg-safe-soft text-safe" },
  reviewed: { label: "Reviewed", className: "bg-accent/15 text-accent" },
};

export function SubjectSubmissions({
  subjectId,
  submissions,
}: {
  subjectId: string;
  submissions: SubjectSubmission[];
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SubjectSubmission | null>(null);
  const [filter, setFilter] = useState<"all" | "pending">("all");
  const mut = useRollbookMutations();

  const pendingCount = submissions.filter((s) => s.status === "pending").length;
  const visible =
    filter === "pending" ? submissions.filter((s) => s.status === "pending") : submissions;

  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold">
            Assignments &amp; presentations
          </h2>
          <p className="mt-0.5 text-sm text-ink-soft">
            Dated coursework tracker and log (no attendance credit).
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <Plus className="size-4" aria-hidden />
          Add record
        </Button>
      </div>

      {pendingCount > 0 && (
        <div className="mt-3 flex items-center gap-1.5" role="group" aria-label="Filter coursework">
          {(
            [
              { id: "all", label: `All (${submissions.length})` },
              { id: "pending", label: `Pending (${pendingCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                "min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors",
                filter === tab.id
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-line bg-page text-ink-soft hover:border-line-strong",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {visible.length === 0 ? (
        <p className="mt-2 text-sm text-ink-faint">
          {filter === "pending"
            ? "No pending assignments or presentations."
            : "No assignments, presentations, or labs recorded yet."}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {visible.map((item) => {
            const stMeta = STATUS_META[item.status ?? "submitted"];
            return (
              <li key={item.id}>
                <Card className="p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                          {kindLabel(item.kind)} ·{" "}
                          <span className="tabular-nums">
                            {format(parseISODate(item.submittedOn), "d MMM yyyy")}
                          </span>
                        </p>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            stMeta.className,
                          )}
                        >
                          {stMeta.label}
                        </span>
                        {item.dueOn && item.status === "pending" && (
                          <span className="rounded-full bg-paper px-2 py-0.5 text-[10px] font-medium tabular-nums text-ink-soft">
                            Due {format(parseISODate(item.dueOn), "d MMM")}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 font-medium">{item.topic}</p>
                      {item.notes ? (
                        <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink-soft">
                          {item.notes}
                        </p>
                      ) : null}
                      {item.status === "pending" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="mt-2 -ml-2 h-8 text-xs text-safe"
                          disabled={mut.upsertSubjectSubmission.isPending}
                          onClick={async () => {
                            try {
                              await mut.upsertSubjectSubmission.mutateAsync({
                                id: item.id,
                                subjectId: item.subjectId,
                                kind: item.kind,
                                topic: item.topic,
                                submittedOn: localISODate(),
                                status: "submitted",
                                dueOn: item.dueOn,
                                notes: item.notes,
                              });
                              toast.success("Marked as submitted.");
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Could not update.",
                              );
                            }
                          }}
                        >
                          <Check className="size-3.5" />
                          Mark submitted
                        </Button>
                      )}
                    </div>
                    <SubmissionActions
                      item={item}
                      onEdit={() => {
                        setEditing(item);
                        setOpen(true);
                      }}
                    />
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <SubmissionFormDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setEditing(null);
        }}
        subjectId={subjectId}
        existing={editing}
      />
    </section>
  );
}

function SubmissionActions({
  item,
  onEdit,
}: {
  item: SubjectSubmission;
  onEdit: () => void;
}) {
  const mut = useRollbookMutations();
  return (
    <div className="flex shrink-0">
      <button
        type="button"
        aria-label="Edit record"
        onClick={onEdit}
        className="grid size-11 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-paper hover:text-ink"
      >
        <Pencil className="size-4" />
      </button>
      <button
        type="button"
        aria-label="Delete record"
        onClick={async () => {
          if (!confirm(`Remove "${item.topic}"?`)) return;
          try {
            await mut.deleteSubjectSubmission.mutateAsync(item.id);
            toast.success("Record removed.");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not delete.");
          }
        }}
        className="grid size-11 place-items-center rounded-[var(--radius-sm)] text-warn hover:bg-warn-soft"
      >
        <Trash2 className="size-4" />
      </button>
    </div>
  );
}

function SubmissionFormDialog({
  open,
  onOpenChange,
  subjectId,
  existing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjectId: string;
  existing: SubjectSubmission | null;
}) {
  const mut = useRollbookMutations();
  const [kind, setKind] = useState<SubmissionKind>("assignment");
  const [status, setStatus] = useState<SubmissionStatus>("submitted");
  const [topic, setTopic] = useState("");
  const [submittedOn, setSubmittedOn] = useState(localISODate());
  const [dueOn, setDueOn] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    if (existing) {
      setKind(existing.kind);
      setStatus(existing.status ?? "submitted");
      setTopic(existing.topic);
      setSubmittedOn(existing.submittedOn);
      setDueOn(existing.dueOn ?? "");
      setNotes(existing.notes ?? "");
    } else {
      setKind("assignment");
      setStatus("submitted");
      setTopic("");
      setSubmittedOn(localISODate());
      setDueOn("");
      setNotes("");
    }
  }, [open, existing]);

  const title = existing ? "Edit record" : "Add coursework record";

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const trimmedTopic = topic.trim();
          if (!trimmedTopic) {
            toast.error("Please enter a topic.");
            return;
          }
          try {
            await mut.upsertSubjectSubmission.mutateAsync({
              id: existing?.id,
              subjectId: existing?.subjectId ?? subjectId,
              kind,
              topic: trimmedTopic,
              submittedOn,
              status,
              dueOn: dueOn || null,
              notes: notes.trim() ? notes.trim() : null,
            });
            onOpenChange(false);
            toast.success(existing ? "Record updated." : "Record saved.");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not save.");
          }
        }}
      >
        <p className="text-sm text-ink-soft">
          For your own log only — does not add attendance credit.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <Select
              value={kind}
              onChange={(e) => setKind(e.target.value as SubmissionKind)}
            >
              {SUBMISSION_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value as SubmissionStatus)}
            >
              {SUBMISSION_STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={status === "pending" ? "Assigned / logged on" : "Submitted on"}>
            <Input
              type="date"
              value={submittedOn}
              onChange={(e) => setSubmittedOn(e.target.value)}
              required
            />
          </Field>
          <Field label="Due date (optional)">
            <Input
              type="date"
              value={dueOn}
              onChange={(e) => setDueOn(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Topic / title">
          <Input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            required
            maxLength={160}
            placeholder="e.g. Unit 3 ER Diagram assignment"
          />
        </Field>
        <Field label="Notes (optional)">
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={500}
            placeholder="Slides shared, remarks, submission format…"
          />
        </Field>
        <Button
          type="submit"
          className="w-full"
          disabled={mut.upsertSubjectSubmission.isPending}
        >
          {mut.upsertSubjectSubmission.isPending
            ? "Saving…"
            : existing
              ? "Save changes"
              : "Save record"}
        </Button>
      </form>
    </Dialog>
  );
}
