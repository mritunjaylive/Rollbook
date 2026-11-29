import { useId, useState } from "react";
import { CREDIT_TYPES } from "@/lib/rollbook/days";
import { dedupeTeachers } from "@/lib/rollbook/derive";
import type { CreditGrant, CreditType, Subject } from "@/lib/rollbook/types";
import { localISODate } from "@/lib/utils";
import { Button } from "./ui/button";
import { Field, Input, Select, Textarea } from "./ui/input";

export function CreditForm({
  subject,
  initial,
  onSubmit,
  busy,
}: {
  subject: Subject;
  initial?: CreditGrant;
  onSubmit: (data: {
    amount: number;
    type: CreditType;
    teacherName: string;
    grantedOn: string;
    note: string;
  }) => void | Promise<void>;
  busy?: boolean;
}) {
  const datalistId = useId();
  const teacherOptions = dedupeTeachers([
    ...(subject.teachers ?? []),
    subject.defaultTeacher,
  ]);
  const primaryTeacher = teacherOptions[0] ?? "";

  const [amount, setAmount] = useState(initial?.amount ?? 1);
  const [type, setType] = useState<CreditType>(initial?.type ?? "assignment");
  const [teacherName, setTeacherName] = useState(
    initial ? initial.teacherName : primaryTeacher,
  );
  const [grantedOn, setGrantedOn] = useState(initial?.grantedOn ?? localISODate());
  const [note, setNote] = useState(initial?.note ?? "");

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit({
          amount,
          type,
          teacherName: teacherName.trim(),
          grantedOn,
          note: note.trim(),
        });
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Classes granted">
          <Input
            type="number"
            min={1}
            max={40}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value) || 1)}
          />
        </Field>
        <Field label="Type">
          <Select
            value={type}
            onChange={(e) => setType(e.target.value as CreditType)}
          >
            {CREDIT_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Teacher">
        <datalist id={datalistId}>
          {teacherOptions.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <Input
          list={datalistId}
          value={teacherName}
          onChange={(e) => setTeacherName(e.target.value)}
          placeholder="Who accepted the makeup"
        />
      </Field>
      <Field label="Date granted">
        <Input
          type="date"
          value={grantedOn}
          onChange={(e) => setGrantedOn(e.target.value)}
        />
      </Field>
      <Field label="Remark (optional)">
        <Textarea
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why was this credit given? e.g. Unit 3 assignment accepted"
        />
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? "Saving…" : initial ? "Save credit" : "Add credit"}
      </Button>
    </form>
  );
}
