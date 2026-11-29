import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useRollbookMutations } from "@/lib/rollbook/queries";
import type { Semester } from "@/lib/rollbook/types";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { Field, Input } from "./ui/input";

export function EditRoutineDialog({
  routine,
  open,
  onOpenChange,
}: {
  routine: Semester | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const mut = useRollbookMutations();
  const [semesterName, setSemesterName] = useState("");
  const [startDate, setStartDate] = useState("");

  useEffect(() => {
    if (routine) {
      setSemesterName(routine.semesterName);
      setStartDate(routine.startDate ?? "");
    }
  }, [routine]);

  if (!routine) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Edit routine">
      <form
        className="mt-3 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await mut.upsertSemester.mutateAsync({
              id: routine.id,
              semesterName,
              startDate: startDate || null,
            });
            toast.success("Routine updated.");
            onOpenChange(false);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not update routine.");
          }
        }}
      >
        <Field label="Routine name">
          <Input
            value={semesterName}
            onChange={(e) => setSemesterName(e.target.value)}
            required
            placeholder="e.g. Routine 2"
          />
        </Field>
        <Field label="Start date">
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            {startDate ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStartDate("")}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </Field>
        <Button type="submit" className="w-full" disabled={mut.upsertSemester.isPending}>
          {mut.upsertSemester.isPending ? "Saving…" : "Save"}
        </Button>
      </form>
    </Dialog>
  );
}
