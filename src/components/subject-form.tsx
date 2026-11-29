import { Plus, Star, Trash2, X } from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { normalizeTeachers } from "@/lib/rollbook/derive";
import { useRollbookMutations } from "@/lib/rollbook/queries";
import type { Subject } from "@/lib/rollbook/types";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { Field, Input, Textarea } from "./ui/input";

export type SubjectFormData = {
  name: string;
  code: string | null;
  teachers: string[];
  description: string | null;
};

const MAX_TEACHERS = 10;

export function SubjectForm({
  initial,
  onSubmit,
  busy,
  submitLabel,
}: {
  initial?: Subject;
  onSubmit: (data: SubjectFormData) => void | Promise<void>;
  busy?: boolean;
  submitLabel?: string;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [code, setCode] = useState(initial?.code ?? "");
  const [teachers, setTeachers] = useState<string[]>(() =>
    initial ? normalizeTeachers(initial.teachers, initial.defaultTeacher) : [],
  );
  const [teacherDraft, setTeacherDraft] = useState("");
  const [description, setDescription] = useState(initial?.description ?? "");

  function addTeacherFromDraft(raw = teacherDraft) {
    const parts = raw
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      setTeacherDraft("");
      return teachers;
    }
    const next = normalizeTeachers([...teachers, ...parts]);
    setTeachers(next);
    setTeacherDraft("");
    return next;
  }

  function handleTeacherKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTeacherFromDraft();
    }
  }

  function removeTeacher(index: number) {
    setTeachers((prev) => prev.filter((_, i) => i !== index));
  }

  function makePrimary(index: number) {
    if (index <= 0 || index >= teachers.length) return;
    setTeachers((prev) => {
      const picked = prev[index];
      return [picked, ...prev.filter((_, i) => i !== index)];
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const finalTeachers = addTeacherFromDraft();
    void onSubmit({
      name: name.trim(),
      code: code.trim() || null,
      teachers: finalTeachers,
      description: description.trim() || null,
    });
  }

  const atLimit = teachers.length >= MAX_TEACHERS;

  return (
    <form className="space-y-3" onSubmit={handleSubmit}>
      <Field label="Subject name">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={120}
          placeholder="e.g. Data Structures"
        />
      </Field>

      <Field label="Subject code">
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          maxLength={40}
          placeholder="e.g. CS301 (optional)"
        />
      </Field>

      <Field label={`Teachers (${teachers.length}/${MAX_TEACHERS})`}>
        {teachers.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-2">
            {teachers.map((t, idx) => (
              <li
                key={t.toLowerCase()}
                className="flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-paper pl-3 pr-1.5 py-1 text-sm text-ink"
              >
                <span className="font-medium">{t}</span>
                {idx === 0 ? (
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                    Primary
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => makePrimary(idx)}
                    className="inline-flex min-h-7 items-center gap-1 rounded-full bg-line/60 px-2 py-0.5 text-[11px] font-medium text-ink-soft hover:bg-line hover:text-ink"
                  >
                    <Star className="size-3" />
                    Make primary
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => removeTeacher(idx)}
                  aria-label={`Remove ${t}`}
                  className="grid size-7 place-items-center rounded-full text-ink-soft hover:bg-warn-soft hover:text-warn"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input
            value={teacherDraft}
            onChange={(e) => setTeacherDraft(e.target.value)}
            onKeyDown={handleTeacherKeyDown}
            disabled={atLimit}
            maxLength={120}
            placeholder={
              atLimit
                ? "Maximum 10 teachers reached"
                : "Type teacher name and press Enter or Add"
            }
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => addTeacherFromDraft()}
            disabled={atLimit || !teacherDraft.trim()}
            className="shrink-0"
          >
            <Plus className="size-4" />
            Add
          </Button>
        </div>
      </Field>

      <Field label="Notes / description">
        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          placeholder="Room number, syllabus notes… (optional)"
          className="min-h-20"
        />
      </Field>

      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? "Saving…" : submitLabel ?? (initial ? "Save changes" : "Add subject")}
      </Button>
    </form>
  );
}

export function EditSubjectDialog({
  open,
  onOpenChange,
  subject,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  subject: Subject;
  onDeleted?: () => void;
}) {
  const mut = useRollbookMutations();
  const subjectKey = [
    subject.id,
    subject.name,
    subject.code ?? "",
    subject.teachers.join("|"),
    subject.description ?? "",
  ].join("::");

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Edit subject">
      <SubjectForm
        key={subjectKey}
        initial={subject}
        busy={mut.upsertSubject.isPending}
        onSubmit={async (data) => {
          try {
            await mut.upsertSubject.mutateAsync({
              id: subject.id,
              semesterId: subject.semesterId,
              name: data.name,
              code: data.code,
              teachers: data.teachers,
              defaultTeacher: data.teachers[0] ?? null,
              description: data.description,
            });
            onOpenChange(false);
            toast.success("Subject updated.");
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not save.");
          }
        }}
      />
      <div className="mt-4 border-t border-line pt-3">
        <Button
          type="button"
          variant="outline"
          className="w-full text-warn"
          disabled={mut.deleteSubject.isPending}
          onClick={async () => {
            if (
              !confirm(
                `Delete "${subject.name}"? All attendance marks, periods, and credits for it will be removed.`,
              )
            ) {
              return;
            }
            try {
              await mut.deleteSubject.mutateAsync(subject.id);
              onOpenChange(false);
              toast.success("Subject removed.");
              onDeleted?.();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not delete subject.");
            }
          }}
        >
          <Trash2 className="size-4" />
          {mut.deleteSubject.isPending ? "Deleting…" : "Delete subject"}
        </Button>
      </div>
    </Dialog>
  );
}
