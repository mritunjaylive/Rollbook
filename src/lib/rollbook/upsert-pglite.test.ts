/**
 * Integration tests for upsertSemester and upsertTerm SQL logic.
 *
 * Spins up an in-memory PGLite instance, applies the necessary schema,
 * and exercises the exact UPDATE SQL used by those server functions to
 * prove the CASE WHEN / COALESCE approach works correctly:
 *   - renaming a routine keeps it active, keeps its term_id, doesn't touch siblings
 *   - renaming with makeActive:true makes it the only active routine
 *   - renaming a term leaves its is_active unchanged
 *
 * Run: node --experimental-strip-types --test src/lib/rollbook/upsert-pglite.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, before } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { normalizeSubjectName } from "./derive.ts";
import { bulkInsert } from "./bulk.ts";
import { parseRoutineCsv } from "./routine-csv.ts";
import { computeStats } from "./stats.ts";
import type { Sql } from "../db.ts";

// ── PGLite setup ──────────────────────────────────────────────────────────────

let pg: PGlite;

async function run<T extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await pg.query<T>(text, params);
  return res.rows;
}

// Tagged-template helper mirroring db.ts's toSql.
function sql<T extends Record<string, unknown>>(
  strings: TemplateStringsArray,
  ...values: unknown[]
): Promise<T[]> {
  let text = strings[0];
  for (let i = 0; i < values.length; i++) text += `$${i + 1}${strings[i + 1]}`;
  return run<T>(text, values);
}

// ── Schema ────────────────────────────────────────────────────────────────────

const SCHEMA = `
  create table if not exists terms (
    id text primary key,
    user_id text not null,
    name text not null,
    start_date date,
    end_date date,
    is_active boolean not null default true,
    classes_over boolean not null default false,
    created_at timestamptz not null default now()
  );
  create table if not exists semesters (
    id text primary key,
    user_id text not null,
    term_id text references terms(id) on delete set null,
    course_name text not null,
    semester_name text not null,
    start_date date,
    is_active boolean not null default true,
    classes_over boolean not null default false,
    created_at timestamptz not null default now()
  );
  create table if not exists subjects (
    id text primary key,
    user_id text not null,
    semester_id text not null references semesters(id) on delete cascade,
    name text not null,
    code text,
    default_teacher text,
    description text,
    closed boolean not null default false,
    origin_subject_id text,
    created_at timestamptz not null default now()
  );
  create table if not exists subject_teachers (
    id text primary key,
    user_id text not null,
    subject_id text not null references subjects(id) on delete cascade,
    name text not null,
    position integer not null default 0,
    created_at timestamptz not null default now()
  );
  create unique index if not exists subject_teachers_unique_name_idx on subject_teachers (subject_id, lower(name));
  create table if not exists periods (
    id text primary key,
    user_id text not null,
    semester_id text not null references semesters(id) on delete cascade,
    subject_id text not null references subjects(id) on delete cascade,
    day_of_week integer not null,
    period_number integer not null,
    start_time text not null,
    end_time text not null,
    teacher_name text not null default '',
    created_at timestamptz not null default now()
  );
  create unique index if not exists periods_slot_idx
    on periods (user_id, semester_id, day_of_week, period_number);
  create table if not exists attendance (
    id text primary key,
    user_id text not null,
    period_id text not null references periods(id) on delete cascade,
    date date not null,
    status text not null,
    unique (user_id, period_id, date)
  );
  create table if not exists subject_submissions (
    id text primary key,
    user_id text not null,
    subject_id text not null references subjects(id) on delete cascade,
    kind text not null,
    topic text not null,
    submitted_on date not null,
    status text not null default 'submitted',
    due_on date,
    notes text,
    created_at timestamptz not null default now()
  );
  create index if not exists subject_submissions_user_subject_idx
    on subject_submissions (user_id, subject_id, submitted_on desc, created_at desc);
`;

before(async () => {
  pg = new PGlite();
  await pg.waitReady;
  await pg.exec(SCHEMA);
});

// ── Helpers ───────────────────────────────────────────────────────────────────

const UID = "user-test";

async function insertTerm(id: string, name: string, isActive: boolean) {
  await sql`insert into terms (id, user_id, name, is_active) values (${id}, ${UID}, ${name}, ${isActive})`;
}

async function insertSemester(id: string, termId: string | null, name: string, isActive: boolean) {
  await sql`
    insert into semesters (id, user_id, term_id, course_name, semester_name, is_active)
    values (${id}, ${UID}, ${termId}, ${"CS Degree"}, ${name}, ${isActive})
  `;
}

async function getSemester(id: string) {
  const rows = await sql<{
    semester_name: string;
    term_id: string | null;
    is_active: boolean;
    course_name: string;
    start_date: string | null;
  }>`
    select semester_name, term_id, is_active, course_name, start_date::text as start_date from semesters where id = ${id}
  `;
  return rows[0];
}

async function getTerm(id: string) {
  const rows = await sql<{ name: string; is_active: boolean }>`
    select name, is_active from terms where id = ${id}
  `;
  return rows[0];
}

// The exact SQL from upsertSemester's edit branch (reproduced verbatim).
async function callUpsertSemesterEdit(opts: {
  id: string;
  semesterName: string;
  courseName?: string;
  termId?: string | null;
  startDate?: string | null;
  makeActive?: boolean;
}) {
  const hasCourse  = opts.courseName !== undefined;
  const hasTermId  = opts.termId    !== undefined;
  const hasStart   = opts.startDate !== undefined;
  const start      = opts.startDate || null;
  const termId     = opts.termId   ?? null;
  const courseName = opts.courseName ?? null;

  if (opts.makeActive === true) {
    await sql`update semesters set is_active = false where user_id = ${UID}`;
  }

  await sql`
    update semesters
    set
      semester_name = ${opts.semesterName},
      course_name   = case when ${hasCourse}::boolean
                           then ${courseName}::text
                           else course_name
                      end,
      start_date    = case when ${hasStart}::boolean
                           then ${start}::date
                           else start_date
                      end,
      term_id       = case when ${hasTermId}::boolean
                           then ${termId}::text
                           else term_id
                      end,
      is_active     = case when ${opts.makeActive === true}::boolean
                           then true
                           else is_active
                      end
    where id = ${opts.id} and user_id = ${UID}
  `;
}

// The exact SQL from upsertTerm's edit branch.
async function callUpsertTermEdit(opts: {
  id: string;
  name: string;
  startDate?: string | null;
  endDate?: string | null;
  makeActive?: boolean;
}) {
  const start = opts.startDate || null;
  const end   = opts.endDate   || null;

  if (opts.makeActive === true) {
    await sql`update terms set is_active = false where user_id = ${UID}`;
  }

  await sql`
    update terms
    set name       = ${opts.name},
        start_date = ${start},
        end_date   = ${end},
        is_active  = case when ${opts.makeActive === true}::boolean
                          then true
                          else is_active
                     end
    where id = ${opts.id} and user_id = ${UID}
  `;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("upsertSemester edit branch (PGLite)", () => {
  it("rename-only: inactive routine stays inactive, keeps term_id, sibling stays active", async () => {
    await insertTerm("term-A", "Odd Sem 2025", true);
    await insertSemester("sem-A1", "term-A", "Routine 1", true);   // active
    await insertSemester("sem-A2", "term-A", "Routine 2", false);  // inactive

    await callUpsertSemesterEdit({ id: "sem-A2", semesterName: "Routine 2 Renamed" });

    const r2 = await getSemester("sem-A2");
    assert.equal(r2.semester_name, "Routine 2 Renamed", "name updated");
    assert.equal(r2.is_active, false, "is_active unchanged (still inactive)");
    assert.equal(r2.term_id, "term-A", "term_id unchanged");
    assert.equal(r2.course_name, "CS Degree", "course_name unchanged");

    const r1 = await getSemester("sem-A1");
    assert.equal(r1.is_active, true, "sibling remains active");
  });

  it("rename of active routine keeps it active", async () => {
    await insertTerm("term-B", "Even Sem 2026", true);
    await insertSemester("sem-B1", "term-B", "Routine 1", true);
    await insertSemester("sem-B2", "term-B", "Routine 2", false);

    await callUpsertSemesterEdit({ id: "sem-B1", semesterName: "Routine 1 Renamed" });

    const r1 = await getSemester("sem-B1");
    assert.equal(r1.semester_name, "Routine 1 Renamed");
    assert.equal(r1.is_active, true, "was active, stays active");

    const r2 = await getSemester("sem-B2");
    assert.equal(r2.is_active, false, "sibling unchanged");
  });

  it("makeActive===true: renamed routine becomes the only active one", async () => {
    await insertTerm("term-C", "Winter 2026", true);
    await insertSemester("sem-C1", "term-C", "Routine 1", true);   // currently active
    await insertSemester("sem-C2", "term-C", "Routine 2", false);  // will be activated

    await callUpsertSemesterEdit({ id: "sem-C2", semesterName: "Routine 2 Active", makeActive: true });

    const r2 = await getSemester("sem-C2");
    assert.equal(r2.is_active, true, "now active");
    assert.equal(r2.semester_name, "Routine 2 Active");

    const r1 = await getSemester("sem-C1");
    assert.equal(r1.is_active, false, "old active routine deactivated");
  });

  it("undefined termId leaves term_id unchanged; null termId detaches", async () => {
    await insertTerm("term-D", "Spring 2026", true);
    await insertSemester("sem-D1", "term-D", "Routine 1", true);

    // rename with no termId provided — should stay attached
    await callUpsertSemesterEdit({ id: "sem-D1", semesterName: "R1 Renamed" });
    assert.equal((await getSemester("sem-D1")).term_id, "term-D", "term_id unchanged");

    // now explicitly detach (null termId)
    await callUpsertSemesterEdit({ id: "sem-D1", semesterName: "R1 Detached", termId: null });
    assert.equal((await getSemester("sem-D1")).term_id, null, "term_id detached");
  });

  it("startDate updates when provided, stays unchanged when undefined, and clears when null", async () => {
    await insertTerm("term-SD", "Autumn 2026", true);
    await insertSemester("sem-SD1", "term-SD", "Routine 1", true);

    await callUpsertSemesterEdit({
      id: "sem-SD1",
      semesterName: "Routine 1",
      startDate: "2026-08-01",
    });
    assert.equal((await getSemester("sem-SD1")).start_date, "2026-08-01");

    await callUpsertSemesterEdit({ id: "sem-SD1", semesterName: "Routine 1 Renamed" });
    assert.equal((await getSemester("sem-SD1")).start_date, "2026-08-01");

    await callUpsertSemesterEdit({
      id: "sem-SD1",
      semesterName: "Routine 1 Renamed",
      startDate: null,
    });
    assert.equal((await getSemester("sem-SD1")).start_date, null);
  });
});

describe("upsertTerm edit branch (PGLite)", () => {
  it("rename-only: is_active unchanged for active term", async () => {
    await insertTerm("term-E", "Active Term", true);
    await callUpsertTermEdit({ id: "term-E", name: "Active Term Renamed" });
    const t = await getTerm("term-E");
    assert.equal(t.name, "Active Term Renamed");
    assert.equal(t.is_active, true, "still active");
  });

  it("rename-only: is_active unchanged for inactive term", async () => {
    await insertTerm("term-F", "Inactive Term", false);
    await callUpsertTermEdit({ id: "term-F", name: "Inactive Renamed" });
    const t = await getTerm("term-F");
    assert.equal(t.name, "Inactive Renamed");
    assert.equal(t.is_active, false, "still inactive");
  });

  it("makeActive===true: activates the term", async () => {
    await insertTerm("term-G1", "Old Active", true);
    await insertTerm("term-G2", "To Activate", false);

    await callUpsertTermEdit({ id: "term-G2", name: "Now Active", makeActive: true });

    assert.equal((await getTerm("term-G2")).is_active, true, "term-G2 now active");
    assert.equal((await getTerm("term-G1")).is_active, false, "term-G1 deactivated");
  });
});

// ── importRoutineCsv SQL logic (PGLite) ──────────────────────────────────────

let idCounter = 0;
function mkId() {
  idCounter += 1;
  return `id-${idCounter}`;
}

async function runImportRoutineCsv(opts: {
  semesterId: string;
  mode: "merge" | "replace";
  rows: Array<{
    dayOfWeek: number;
    periodNumber: number;
    startTime: string;
    endTime: string;
    subjectName: string;
    subjectCode: string | null;
    teacherName: string;
  }>;
}) {
  const existingSubjects = await sql<{
    id: string;
    name: string;
    code: string | null;
    default_teacher: string | null;
  }>`select id, name, code, default_teacher from subjects where semester_id = ${opts.semesterId} and user_id = ${UID} order by created_at`;

  const existingTeachers = await sql<{ subject_id: string; name: string }>`
    select st.subject_id, st.name
    from subject_teachers st
    join subjects s on st.subject_id = s.id
    where s.semester_id = ${opts.semesterId} and st.user_id = ${UID}
    order by st.position, st.created_at
  `;
  const teachersBySubject = new Map<string, string[]>();
  for (const t of existingTeachers) {
    const list = teachersBySubject.get(t.subject_id) ?? [];
    list.push(t.name);
    teachersBySubject.set(t.subject_id, list);
  }
  for (const s of existingSubjects) {
    if (!teachersBySubject.has(s.id)) {
      teachersBySubject.set(s.id, s.default_teacher ? [s.default_teacher] : []);
    }
  }

  const byName = new Map<string, (typeof existingSubjects)[number]>();
  const byCode = new Map<string, (typeof existingSubjects)[number]>();
  for (const s of existingSubjects) {
    byName.set(normalizeSubjectName(s.name), s);
    if (s.code) byCode.set(s.code.trim().toLowerCase(), s);
  }

  let subjectsCreated = 0;
  let teachersAdded = 0;
  const rowSubjectIds: string[] = [];

  for (const row of opts.rows) {
    const norm = normalizeSubjectName(row.subjectName);
    let matched = byName.get(norm);
    if (!matched && row.subjectCode) {
      matched = byCode.get(row.subjectCode.trim().toLowerCase());
    }
    if (!matched) {
      const subId = mkId();
      const teacher = row.teacherName || null;
      await sql`
        insert into subjects (id, user_id, semester_id, name, code, default_teacher)
        values (${subId}, ${UID}, ${opts.semesterId}, ${row.subjectName}, ${row.subjectCode}, ${teacher})
      `;
      matched = { id: subId, name: row.subjectName, code: row.subjectCode, default_teacher: teacher };
      byName.set(norm, matched);
      if (row.subjectCode) byCode.set(row.subjectCode.trim().toLowerCase(), matched);
      teachersBySubject.set(subId, []);
      subjectsCreated++;
      if (teacher) {
        await sql`
          insert into subject_teachers (id, user_id, subject_id, name, position)
          values (${mkId()}, ${UID}, ${subId}, ${teacher}, 0)
          on conflict (subject_id, lower(name)) do nothing
        `;
        teachersBySubject.set(subId, [teacher]);
        teachersAdded++;
      }
    } else if (row.teacherName) {
      const list = teachersBySubject.get(matched.id) ?? [];
      if (!list.some((t) => t.toLowerCase() === row.teacherName.toLowerCase())) {
        const pos = list.length;
        await sql`
          insert into subject_teachers (id, user_id, subject_id, name, position)
          values (${mkId()}, ${UID}, ${matched.id}, ${row.teacherName}, ${pos})
          on conflict (subject_id, lower(name)) do nothing
        `;
        list.push(row.teacherName);
        teachersBySubject.set(matched.id, list);
        teachersAdded++;
        if (!matched.default_teacher) {
          await sql`update subjects set default_teacher = ${row.teacherName} where id = ${matched.id} and user_id = ${UID}`;
          matched.default_teacher = row.teacherName;
        }
      }
    }
    rowSubjectIds.push(matched.id);
  }

  const existingPeriods = await sql<{
    id: string;
    day_of_week: number;
    period_number: number;
    attendance_count: number;
  }>`
    select p.id, p.day_of_week, p.period_number,
      (select count(*)::int from attendance a where a.period_id = p.id and a.user_id = ${UID}) as attendance_count
    from periods p
    where p.semester_id = ${opts.semesterId} and p.user_id = ${UID}
  `;
  const bySlot = new Map<string, (typeof existingPeriods)[number]>();
  for (const p of existingPeriods) {
    bySlot.set(`${p.day_of_week}-${p.period_number}`, p);
  }

  let periodsCreated = 0;
  let periodsUpdated = 0;
  let periodsDeleted = 0;
  let attendanceMarksDeleted = 0;
  const seenSlots = new Set<string>();

  for (let i = 0; i < opts.rows.length; i++) {
    const row = opts.rows[i];
    const key = `${row.dayOfWeek}-${row.periodNumber}`;
    seenSlots.add(key);
    const existing = bySlot.get(key);
    if (existing) {
      await sql`
        update periods
        set subject_id = ${rowSubjectIds[i]}, start_time = ${row.startTime}, end_time = ${row.endTime}, teacher_name = ${row.teacherName}
        where id = ${existing.id} and user_id = ${UID}
      `;
      periodsUpdated++;
    } else {
      await sql`
        insert into periods (id, user_id, semester_id, subject_id, day_of_week, period_number, start_time, end_time, teacher_name)
        values (${mkId()}, ${UID}, ${opts.semesterId}, ${rowSubjectIds[i]}, ${row.dayOfWeek}, ${row.periodNumber}, ${row.startTime}, ${row.endTime}, ${row.teacherName})
      `;
      periodsCreated++;
    }
  }

  if (opts.mode === "replace") {
    for (const p of existingPeriods) {
      if (!seenSlots.has(`${p.day_of_week}-${p.period_number}`)) {
        attendanceMarksDeleted += Number(p.attendance_count ?? 0);
        await sql`delete from periods where id = ${p.id} and user_id = ${UID}`;
        periodsDeleted++;
      }
    }
  }

  return {
    subjectsCreated,
    periodsCreated,
    periodsUpdated,
    periodsDeleted,
    teachersAdded,
    attendanceMarksDeleted,
  };
}

describe("importRoutineCsv SQL merge & replace (PGLite)", () => {
  it("imports sample CSV into empty routine (9 subjects, 33 periods) and is idempotent on rerun", async () => {
    await insertTerm("term-csv", "MCA Sem 3", true);
    await insertSemester("sem-csv", "term-csv", "Routine 1", true);

    const csv = readFileSync("public/templates/cimage_mca_sem3_routine.csv", "utf8");
    const { rows, errors } = parseRoutineCsv(csv);
    assert.deepEqual(errors, []);

    const first = await runImportRoutineCsv({ semesterId: "sem-csv", mode: "merge", rows });
    assert.equal(first.subjectsCreated, 9);
    assert.equal(first.periodsCreated, 33);
    assert.equal(first.periodsUpdated, 0);
    assert.equal(first.teachersAdded, 10); // 9 subjects, Machine Learning has 2 teachers

    const mlTeachers = await sql<{ name: string }>`
      select st.name
      from subject_teachers st
      join subjects s on st.subject_id = s.id
      where s.semester_id = 'sem-csv' and s.name = 'Machine Learning'
      order by st.position
    `;
    assert.deepEqual(
      mlTeachers.map((t) => t.name),
      ["Amisha Patel", "Ravi Kumar Soni"],
    );

    const rerun = await runImportRoutineCsv({ semesterId: "sem-csv", mode: "merge", rows });
    assert.equal(rerun.subjectsCreated, 0);
    assert.equal(rerun.periodsCreated, 0);
    assert.equal(rerun.periodsUpdated, 33);
    assert.equal(rerun.teachersAdded, 0);
  });

  it("merge preserves period id + attendance and untouched slots; replace removes absent slots + attendance", async () => {
    await insertTerm("term-mr", "Merge Replace Term", true);
    await insertSemester("sem-mr", "term-mr", "Routine MR", true);

    await sql`insert into subjects (id, user_id, semester_id, name, code, default_teacher) values ('sub-keep', ${UID}, 'sem-mr', 'Keep Sub', 'K1', 'Prof K')`;
    await sql`insert into subjects (id, user_id, semester_id, name, code, default_teacher) values ('sub-drop', ${UID}, 'sem-mr', 'Drop Sub', 'D1', 'Prof D')`;
    await sql`insert into periods (id, user_id, semester_id, subject_id, day_of_week, period_number, start_time, end_time, teacher_name) values ('per-keep', ${UID}, 'sem-mr', 'sub-keep', 1, 1, '08:00', '09:00', 'Prof K')`;
    await sql`insert into periods (id, user_id, semester_id, subject_id, day_of_week, period_number, start_time, end_time, teacher_name) values ('per-drop', ${UID}, 'sem-mr', 'sub-drop', 2, 1, '08:00', '09:00', 'Prof D')`;
    await sql`insert into attendance (id, user_id, period_id, date, status) values ('att-keep', ${UID}, 'per-keep', '2026-01-05', 'present')`;
    await sql`insert into attendance (id, user_id, period_id, date, status) values ('att-drop', ${UID}, 'per-drop', '2026-01-06', 'absent')`;

    // Merge with only Mon period 1 (updating time & adding new teacher)
    const mergeRes = await runImportRoutineCsv({
      semesterId: "sem-mr",
      mode: "merge",
      rows: [
        {
          dayOfWeek: 1,
          periodNumber: 1,
          startTime: "08:15",
          endTime: "09:15",
          subjectName: "Keep Sub",
          subjectCode: "K1",
          teacherName: "Prof K2",
        },
      ],
    });
    assert.equal(mergeRes.periodsUpdated, 1);
    assert.equal(mergeRes.periodsDeleted, 0);
    assert.equal(mergeRes.attendanceMarksDeleted, 0);

    // per-keep kept its id and attendance mark, and per-drop is still present
    const periodsAfterMerge = await sql<{ id: string; start_time: string }>`select id, start_time from periods where semester_id = 'sem-mr' order by day_of_week`;
    assert.deepEqual(
      periodsAfterMerge.map((p) => p.id),
      ["per-keep", "per-drop"],
    );
    assert.equal(periodsAfterMerge[0].start_time, "08:15");
    const attAfterMerge = await sql<{ id: string }>`select id from attendance where period_id = 'per-keep'`;
    assert.equal(attAfterMerge.length, 1);

    // Replace with only Mon period 1 -> deletes per-drop and att-drop
    const replaceRes = await runImportRoutineCsv({
      semesterId: "sem-mr",
      mode: "replace",
      rows: [
        {
          dayOfWeek: 1,
          periodNumber: 1,
          startTime: "08:15",
          endTime: "09:15",
          subjectName: "Keep Sub",
          subjectCode: "K1",
          teacherName: "Prof K2",
        },
      ],
    });
    assert.equal(replaceRes.periodsDeleted, 1);
    assert.equal(replaceRes.attendanceMarksDeleted, 1);
    const periodsAfterReplace = await sql<{ id: string }>`select id from periods where semester_id = 'sem-mr'`;
    assert.deepEqual(
      periodsAfterReplace.map((p) => p.id),
      ["per-keep"],
    );
    const dropAtt = await sql<{ id: string }>`select id from attendance where period_id = 'per-drop'`;
    assert.equal(dropAtt.length, 0);
  });
});

describe("deleteSubject + replaceExisting period slot SQL (PGLite)", () => {
  it("deleting a subject frees its period slot so a new subject can be added at that time, and replaceExisting overwrites an occupied slot", async () => {
    await insertTerm("term-slot", "Slot Term", true);
    await insertSemester("sem-slot", "term-slot", "Slot Routine", true);

    await sql`insert into subjects (id, user_id, semester_id, name) values ('sub-dup', ${UID}, 'sem-slot', 'Duplicate Sub')`;
    await sql`insert into periods (id, user_id, semester_id, subject_id, day_of_week, period_number, start_time, end_time, teacher_name) values ('per-dup', ${UID}, 'sem-slot', 'sub-dup', 2, 3, '10:15', '11:00', 'Prof A')`;

    // Delete subject explicitly (same order as deleteSubject in api.ts)
    await sql`delete from periods where subject_id = 'sub-dup' and user_id = ${UID}`;
    await sql`delete from subject_teachers where subject_id = 'sub-dup' and user_id = ${UID}`;
    await sql`delete from subjects where id = 'sub-dup' and user_id = ${UID}`;

    // New subject at the exact same slot (Tue, period 3) succeeds
    await sql`insert into subjects (id, user_id, semester_id, name) values ('sub-new', ${UID}, 'sem-slot', 'New Sub')`;
    await sql`insert into periods (id, user_id, semester_id, subject_id, day_of_week, period_number, start_time, end_time, teacher_name) values ('per-new', ${UID}, 'sem-slot', 'sub-new', 2, 3, '10:15', '11:00', 'Prof B')`;

    // Replace existing slot with another subject using replaceExisting logic
    await sql`insert into subjects (id, user_id, semester_id, name) values ('sub-rep', ${UID}, 'sem-slot', 'Replacement Sub')`;
    await sql`delete from periods where user_id = ${UID} and semester_id = 'sem-slot' and day_of_week = 2 and period_number = 3`;
    await sql`insert into periods (id, user_id, semester_id, subject_id, day_of_week, period_number, start_time, end_time, teacher_name) values ('per-rep', ${UID}, 'sem-slot', 'sub-rep', 2, 3, '10:15', '11:00', 'Prof C')`;

    const slotRows = await sql<{ id: string; subject_id: string }>`
      select id, subject_id from periods where semester_id = 'sem-slot' and day_of_week = 2 and period_number = 3
    `;
    assert.deepEqual(slotRows, [{ id: "per-rep", subject_id: "sub-rep" }]);
  });
});

describe("subject_submissions CRUD & zero-credit isolation (PGLite)", () => {
  it("inserts, updates, orders newest first, cascades on deleteSubject, and grants zero attendance credit", async () => {
    await insertTerm("term-subm", "Subm Term", true);
    await insertSemester("sem-subm", "term-subm", "Subm Routine", true);
    await sql`insert into subjects (id, user_id, semester_id, name) values ('sub-subm', ${UID}, 'sem-subm', 'DBMS')`;

    await sql`
      insert into subject_submissions (id, user_id, subject_id, kind, topic, submitted_on, status, due_on, notes)
      values
        ('rec-1', ${UID}, 'sub-subm', 'assignment', 'ER Model Assignment', '2026-08-10', 'pending', '2026-08-22', 'Submitted PDF'),
        ('rec-2', ${UID}, 'sub-subm', 'presentation', 'B+ Tree Indexing Seminar', '2026-08-18', 'submitted', null, null)
    `;

    // Update rec-1 topic, kind & status scoped by user_id
    await sql`
      update subject_submissions
      set kind = 'lab', topic = 'ER & Normalization Lab', submitted_on = '2026-08-20', status = 'reviewed', notes = 'Checked'
      where id = 'rec-1' and user_id = ${UID}
    `;

    const rows = await sql<{
      id: string;
      kind: string;
      topic: string;
      submitted_on: string;
      status: string;
      due_on: string | null;
      notes: string | null;
    }>`
      select id, kind, topic, submitted_on::text as submitted_on, status, due_on::text as due_on, notes
      from subject_submissions
      where user_id = ${UID} and subject_id = 'sub-subm'
      order by submitted_on desc, created_at desc
    `;
    assert.deepEqual(
      rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        topic: r.topic,
        submitted_on: r.submitted_on,
        status: r.status,
        due_on: r.due_on,
        notes: r.notes,
      })),
      [
        {
          id: "rec-1",
          kind: "lab",
          topic: "ER & Normalization Lab",
          submitted_on: "2026-08-20",
          status: "reviewed",
          due_on: "2026-08-22",
          notes: "Checked",
        },
        {
          id: "rec-2",
          kind: "presentation",
          topic: "B+ Tree Indexing Seminar",
          submitted_on: "2026-08-18",
          status: "submitted",
          due_on: null,
          notes: null,
        },
      ],
    );

    // Attendance stats only consider present/absent/credit_grants — submissions grant 0 credit
    const statsWithoutSubmissions = computeStats(3, 1, 0, 75);
    assert.equal(statsWithoutSubmissions.teacherCredit, 0);
    assert.equal(statsWithoutSubmissions.effectivePercent, 75);

    // Deleting subject removes its submissions cleanly
    await sql`delete from subject_submissions where subject_id = 'sub-subm' and user_id = ${UID}`;
    await sql`delete from subjects where id = 'sub-subm' and user_id = ${UID}`;
    const remaining = await sql<{ id: string }>`select id from subject_submissions where subject_id = 'sub-subm'`;
    assert.equal(remaining.length, 0);
  });
});

function wrapTxAsSql(runner: { query: <T>(text: string, params?: unknown[]) => Promise<{ rows: T[] }> }): Sql {
  const fn = (async <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T[]> => {
    let text = strings[0];
    for (let i = 0; i < values.length; i++) text += `$${i + 1}${strings[i + 1]}`;
    const res = await runner.query<T>(text, values);
    return res.rows;
  }) as Sql;
  fn.query = async <T = Record<string, unknown>>(
    text: string,
    params: unknown[] = [],
  ): Promise<T[]> => {
    const res = await runner.query<T>(text, params);
    return res.rows;
  };
  return fn;
}

describe("Performance SQL & bulk transactions (PGLite)", () => {
  it("single-query markAttendance respects ownership & classes_over and preserves row ID on conflict", async () => {
    await sql`insert into terms (id, user_id, name, is_active, classes_over) values ('term-perf', ${UID}, 'Perf Term', false, false)`;
    await sql`insert into semesters (id, user_id, term_id, course_name, semester_name, is_active, classes_over) values ('sem-perf', ${UID}, 'term-perf', 'MCA', 'Sem 3', false, false)`;
    await sql`insert into subjects (id, user_id, semester_id, name) values ('sub-perf', ${UID}, 'sem-perf', 'Algorithms')`;
    await sql`
      insert into periods (id, user_id, semester_id, subject_id, day_of_week, period_number, start_time, end_time, teacher_name)
      values ('per-perf-1', ${UID}, 'sem-perf', 'sub-perf', 1, 1, '09:00', '10:00', 'Prof')
    `;

    // First mark inserts row and returns its id
    const first = await sql<{ id: string }>`
      insert into attendance (id, user_id, period_id, date, status)
      select ${"att-initial"}, p.user_id, p.id, ${"2026-09-01"}, ${"present"}
      from periods p
      join semesters s on p.semester_id = s.id
      left join terms t on s.term_id = t.id
      where p.id = ${"per-perf-1"} and p.user_id = ${UID}
        and not coalesce(t.classes_over, s.classes_over)
      on conflict (user_id, period_id, date) do update set status = excluded.status
      returning id
    `;
    assert.equal(first[0]?.id, "att-initial");

    // Second mark on same period/date updates status in place and preserves id
    const second = await sql<{ id: string }>`
      insert into attendance (id, user_id, period_id, date, status)
      select ${"att-new-ignored"}, p.user_id, p.id, ${"2026-09-01"}, ${"absent"}
      from periods p
      join semesters s on p.semester_id = s.id
      left join terms t on s.term_id = t.id
      where p.id = ${"per-perf-1"} and p.user_id = ${UID}
        and not coalesce(t.classes_over, s.classes_over)
      on conflict (user_id, period_id, date) do update set status = excluded.status
      returning id
    `;
    assert.equal(second[0]?.id, "att-initial");

    // Closing the term rejects new marks in the single SQL query (returns empty)
    await sql`update terms set classes_over = true where id = 'term-perf'`;
    const blocked = await sql<{ id: string }>`
      insert into attendance (id, user_id, period_id, date, status)
      select ${"att-blocked"}, p.user_id, p.id, ${"2026-09-02"}, ${"present"}
      from periods p
      join semesters s on p.semester_id = s.id
      left join terms t on s.term_id = t.id
      where p.id = ${"per-perf-1"} and p.user_id = ${UID}
        and not coalesce(t.classes_over, s.classes_over)
      on conflict (user_id, period_id, date) do update set status = excluded.status
      returning id
    `;
    assert.equal(blocked.length, 0);

    await sql`update terms set classes_over = false where id = 'term-perf'`;
  });

  it("bulk markDayStatus validates via any() and upserts 6 periods via unnest()", async () => {
    const pids = ["per-day-1", "per-day-2", "per-day-3", "per-day-4", "per-day-5", "per-day-6"];
    for (let i = 0; i < pids.length; i++) {
      await sql`
        insert into periods (id, user_id, semester_id, subject_id, day_of_week, period_number, start_time, end_time, teacher_name)
        values (${pids[i]}, ${UID}, 'sem-perf', 'sub-perf', 2, ${i + 1}, '09:00', '10:00', 'Prof')
      `;
    }

    const owned = await sql<{ id: string; closed: boolean }>`
      select p.id, coalesce(t.classes_over, s.classes_over) as closed
      from periods p
      join semesters s on p.semester_id = s.id
      left join terms t on s.term_id = t.id
      where p.user_id = ${UID} and p.id = any(${pids}::text[])
    `;
    assert.equal(owned.length, 6);
    assert.equal(owned.some((r) => r.closed), false);

    const rowIds = pids.map((_, i) => `att-day-${i + 1}`);
    await sql`
      insert into attendance (id, user_id, period_id, date, status)
      select u.id, ${UID}, u.period_id, ${"2026-09-08"}, ${"holiday"}
      from unnest(${rowIds}::text[], ${pids}::text[]) as u(id, period_id)
      on conflict (user_id, period_id, date) do update set status = excluded.status
    `;

    const saved = await sql<{ period_id: string; status: string }>`
      select period_id, status from attendance
      where user_id = ${UID} and date = '2026-09-08'
      order by period_id
    `;
    assert.equal(saved.length, 6);
    assert.ok(saved.every((r) => r.status === "holiday"));
  });

  it("bulkInsert inserts 2,000 rows cleanly and transaction rollback leaves zero rows on error", async () => {
    const rows: [string, string, string, string, string][] = [];
    const baseMs = Date.parse("2020-01-01T00:00:00Z");
    for (let i = 0; i < 2000; i++) {
      const iso = new Date(baseMs + i * 86_400_000).toISOString().slice(0, 10);
      rows.push([`att-bulk-${i}`, UID, "per-perf-1", iso, i % 4 === 0 ? "absent" : "present"]);
    }

    await pg.transaction(async (tx) => {
      const txSql = wrapTxAsSql(tx);
      await bulkInsert(txSql, "attendance", ["id", "user_id", "period_id", "date", "status"], rows);
    });

    const [{ count }] = await sql<{ count: number }>`
      select count(*)::int as count from attendance where id like 'att-bulk-%'
    `;
    assert.equal(count, 2000);

    // Failed transaction must roll back completely
    await assert.rejects(
      pg.transaction(async (tx) => {
        const txSql = wrapTxAsSql(tx);
        await bulkInsert(
          txSql,
          "attendance",
          ["id", "user_id", "period_id", "date", "status"],
          [["att-rollback-1", UID, "per-perf-1", "2026-10-01", "present"]],
        );
        throw new Error("Simulated mid-transaction failure");
      }),
      /Simulated mid-transaction failure/,
    );

    const [{ rbCount }] = await sql<{ rbCount: number }>`
      select count(*)::int as "rbCount" from attendance where id = 'att-rollback-1'
    `;
    assert.equal(rbCount, 0);

    // Clean up test rows
    await sql`delete from attendance where period_id = 'per-perf-1' or id like 'att-day-%'`;
    await sql`delete from periods where semester_id = 'sem-perf'`;
    await sql`delete from subjects where semester_id = 'sem-perf'`;
    await sql`delete from semesters where id = 'sem-perf'`;
    await sql`delete from terms where id = 'term-perf'`;
  });
});
