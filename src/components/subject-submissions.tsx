import { format } from "date-fns";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { SUBMISSION_KINDS } from "@/lib/rollbook/days";
import { useRollbookMutations } from "@/lib/rollbook/queries";
import type { SubjectSubmission, SubmissionKind } from "@/lib/rollbook/types";
import { localISODate, parseISODate } from "@/lib/utils";

function kindLabel(kind: SubmissionKind) {
  return SUBMISSION_KINDS.find((k) => k.id === kind)?.label ?? kind;
}

export function SubjectSubmissions({
  subjectId,
  submissions,
}: {
  subjectId: string;
  submissions: SubjectSubmission[];
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SubjectSubmission | null>(null);

  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold">
            Assignments &amp; presentations
          </h2>
          <p className="mt-0.5 text-sm text-ink-soft">
            Dated record of coursework and presentations (no attendance credit).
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

      {submissions.length === 0 ? (
        <p className="mt-2 text-sm text-ink-faint">
          No assignments, presentations, or labs recorded yet.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {submissions.map((item) => (
            <li key={item.id}>
              <Card className="p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-faint">
                      {kindLabel(item.kind)} ·{" "}
                      <span className="tabular-nums">
                        {format(parseISODate(item.submittedOn), "d MMM yyyy")}
                      </span>
                    </p>
                    <p className="mt-0.5 font-medium">{item.topic}</p>
                    {item.notes ? (
                      <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink-soft">
                        {item.notes}
                      </p>
                    ) : null}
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
          ))}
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
        className="grid size-9 place-items-center rounded-[var(--radius-sm)] text-ink-soft hover:bg-paper hover:text-ink"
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
        className="grid size-9 place-items-center rounded-[var(--radius-sm)] text-warn hover:bg-warn-soft"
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
  const [topic, setTopic] = useState("");
  const [submittedOn, setSubmittedOn] = useState(localISODate());
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    if (existing) {
      setKind(existing.kind);
      setTopic(existing.topic);
      setSubmittedOn(existing.submittedOn);
      setNotes(existing.notes ?? "");
    } else {
      setKind("assignment");
      setTopic("");
      setSubmittedOn(localISODate());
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
          <Field label="Date">
            <Input
              type="date"
              value={submittedOn}
              onChange={(e) => setSubmittedOn(e.target.value)}
              required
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
