import type { Subject } from "./types.ts";

export const SUBJECT_COLOR_COUNT = 10;

export function subjectColorIndex(
  subject: Pick<Subject, "id" | "originSubjectId"> | string,
): number {
  const key =
    typeof subject === "string" ? subject : (subject.originSubjectId ?? subject.id);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % SUBJECT_COLOR_COUNT;
}

export function subjectColorVar(index: number): string {
  const normalized =
    ((Math.trunc(index) % SUBJECT_COLOR_COUNT) + SUBJECT_COLOR_COUNT) %
    SUBJECT_COLOR_COUNT;
  return `var(--subj-${normalized + 1})`;
}
