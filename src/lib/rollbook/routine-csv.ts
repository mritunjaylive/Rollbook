import { csvField } from "./csv.ts";
import { weekdayName } from "./days.ts";
import type { Period, Subject } from "./types.ts";

export type RoutineCsvRow = {
  line: number;
  dayOfWeek: number;
  periodNumber: number;
  startTime: string;
  endTime: string;
  subjectName: string;
  subjectCode: string | null;
  teacherName: string;
};

export type RoutineCsvError = {
  line: number;
  message: string;
};

export const ROUTINE_CSV_HEADER = "day,period_no,start_time,end_time,subject,teacher";

export const ROUTINE_CSV_TEMPLATE = [
  ROUTINE_CSV_HEADER,
  "Monday,1,08:00,09:00,Visual Programming [MC-303],Raju Upadhyay",
  "Tuesday,2,09:00,10:00,Cloud Computing AWS,Murali Manohar",
].join("\r\n");

const EXPECTED_HEADERS = ["day", "period_no", "start_time", "end_time", "subject", "teacher"];
const MAX_ROUTINE_ROWS = 200;

const DAY_MAP: Record<string, number> = {
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

type ParsedLine = {
  line: number;
  fields: string[];
};

function parseCsvWithLines(rawText: string): ParsedLine[] {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const rows: ParsedLine[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let rowStartLine = 1;
  let hasContentInRow = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\r") {
          if (next === "\n") i++;
          line++;
          field += "\n";
        } else if (ch === "\n") {
          line++;
          field += "\n";
        } else {
          field += ch;
        }
      }
      continue;
    }

    if (fields.length === 0 && field === "" && !hasContentInRow) {
      rowStartLine = line;
    }

    if (ch === '"' && field === "") {
      inQuotes = true;
      hasContentInRow = true;
    } else if (ch === ",") {
      fields.push(field);
      field = "";
      hasContentInRow = true;
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && next === "\n") i++;
      fields.push(field);
      if (hasContentInRow || fields.some((f) => f.trim() !== "")) {
        rows.push({ line: rowStartLine, fields });
      }
      fields = [];
      field = "";
      hasContentInRow = false;
      line++;
      rowStartLine = line;
    } else {
      field += ch;
      if (ch.trim() !== "") {
        hasContentInRow = true;
      }
    }
  }

  if (hasContentInRow || fields.length > 0 || field.trim() !== "") {
    fields.push(field);
    if (fields.some((f) => f.trim() !== "")) {
      rows.push({ line: rowStartLine, fields });
    }
  }

  return rows;
}

/**
 * RFC 4180 CSV parser. Strips optional UTF-8 BOM, supports CRLF/LF,
 * handles quoted fields and escaped quotes (""), and skips blank lines.
 */
export function parseCsvText(text: string): string[][] {
  return parseCsvWithLines(text).map((r) => r.fields);
}

/**
 * Parses 24-hour (HH:MM / H:MM) or 12-hour (H:MM AM / PM) time into 24-hour HH:MM.
 */
function parseTimeTo24h(raw: string): string | null {
  const s = raw.trim();
  const m12 = s.match(/^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i);
  if (m12) {
    let h = Number(m12[1]);
    const mm = m12[2];
    const ampm = m12[3].toUpperCase();
    if (h < 1 || h > 12) return null;
    if (ampm === "AM") {
      if (h === 12) h = 0;
    } else {
      if (h !== 12) h += 12;
    }
    return `${String(h).padStart(2, "0")}:${mm}`;
  }

  const m24 = s.match(/^(\d{1,2}):([0-5]\d)$/);
  if (m24) {
    const h = Number(m24[1]);
    const mm = m24[2];
    if (h < 0 || h > 23) return null;
    return `${String(h).padStart(2, "0")}:${mm}`;
  }

  return null;
}

function parseSubjectAndCode(raw: string): { subjectName: string; subjectCode: string | null } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
  if (match) {
    return {
      subjectName: match[1].trim(),
      subjectCode: match[2].trim() || null,
    };
  }
  return { subjectName: trimmed, subjectCode: null };
}

/**
 * Parses and validates a fixed-format routine CSV, collecting all errors with
 * 1-based file line numbers.
 */
export function parseRoutineCsv(text: string): {
  rows: RoutineCsvRow[];
  errors: RoutineCsvError[];
} {
  const parsed = parseCsvWithLines(text);
  if (parsed.length === 0) {
    return {
      rows: [],
      errors: [{ line: 1, message: `CSV is empty. Expected header: ${ROUTINE_CSV_HEADER}` }],
    };
  }

  const header = parsed[0];
  const normalizedHeader = header.fields.map((f) => f.trim().toLowerCase());
  const headerMatches =
    normalizedHeader.length === EXPECTED_HEADERS.length &&
    EXPECTED_HEADERS.every((col, i) => normalizedHeader[i] === col);

  if (!headerMatches) {
    return {
      rows: [],
      errors: [
        {
          line: header.line,
          message: `Invalid header. Expected: ${ROUTINE_CSV_HEADER}`,
        },
      ],
    };
  }

  const dataRows = parsed.slice(1);
  const errors: RoutineCsvError[] = [];
  const rows: RoutineCsvRow[] = [];
  const seenSlots = new Map<string, number>();

  if (dataRows.length > MAX_ROUTINE_ROWS) {
    errors.push({
      line: dataRows[MAX_ROUTINE_ROWS].line,
      message: `Too many rows (${dataRows.length}). Maximum allowed is ${MAX_ROUTINE_ROWS}.`,
    });
  }

  const rowsToProcess = dataRows.slice(0, MAX_ROUTINE_ROWS);
  for (const item of rowsToProcess) {
    const { line, fields } = item;
    if (fields.length !== 6) {
      errors.push({
        line,
        message: `Expected 6 columns (${ROUTINE_CSV_HEADER}), got ${fields.length}.`,
      });
      continue;
    }

    const rawDay = fields[0].trim();
    const rawPeriod = fields[1].trim();
    const rawStart = fields[2].trim();
    const rawEnd = fields[3].trim();
    const rawSubject = fields[4].trim();
    const rawTeacher = fields[5].trim();

    let rowValid = true;

    const dayKey = rawDay.toLowerCase();
    let dayOfWeek: number | null = null;
    if (dayKey === "sunday" || dayKey === "sun") {
      errors.push({ line, message: "Sunday is not supported in the routine." });
      rowValid = false;
    } else if (dayKey in DAY_MAP) {
      dayOfWeek = DAY_MAP[dayKey];
    } else {
      errors.push({
        line,
        message: `Invalid day "${rawDay}". Use Monday–Saturday or Mon–Sat.`,
      });
      rowValid = false;
    }

    let periodNumber: number | null = null;
    if (/^\d+$/.test(rawPeriod)) {
      const n = Number(rawPeriod);
      if (n >= 1 && n <= 12) {
        periodNumber = n;
      }
    }
    if (periodNumber === null) {
      errors.push({
        line,
        message: `Invalid period_no "${rawPeriod}". Must be an integer from 1 to 12.`,
      });
      rowValid = false;
    }

    const startTime = parseTimeTo24h(rawStart);
    if (!startTime) {
      errors.push({
        line,
        message: `Invalid start_time "${rawStart}". Expected HH:MM or H:MM AM/PM.`,
      });
      rowValid = false;
    }

    const endTime = parseTimeTo24h(rawEnd);
    if (!endTime) {
      errors.push({
        line,
        message: `Invalid end_time "${rawEnd}". Expected HH:MM or H:MM AM/PM.`,
      });
      rowValid = false;
    }

    if (startTime && endTime && endTime <= startTime) {
      errors.push({
        line,
        message: `end_time (${endTime}) must be after start_time (${startTime}).`,
      });
      rowValid = false;
    }

    const { subjectName, subjectCode } = parseSubjectAndCode(rawSubject);
    if (!subjectName) {
      errors.push({ line, message: "Subject is required." });
      rowValid = false;
    }

    if (dayOfWeek !== null && periodNumber !== null) {
      const slotKey = `${dayOfWeek}-${periodNumber}`;
      const prevLine = seenSlots.get(slotKey);
      if (prevLine !== undefined) {
        errors.push({
          line,
          message: `Duplicate slot (${weekdayName(dayOfWeek)} period ${periodNumber}, already on line ${prevLine}).`,
        });
        rowValid = false;
      } else {
        seenSlots.set(slotKey, line);
      }
    }

    if (rowValid && dayOfWeek !== null && periodNumber !== null && startTime && endTime) {
      rows.push({
        line,
        dayOfWeek,
        periodNumber,
        startTime,
        endTime,
        subjectName,
        subjectCode,
        teacherName: rawTeacher,
      });
    }
  }

  return { rows, errors };
}

/**
 * Exports the current routine periods and subjects to the fixed CSV format.
 */
export function buildRoutineCsv(periods: Period[], subjects: Subject[]): string {
  const subjectById = new Map(subjects.map((s) => [s.id, s]));
  const sorted = [...periods].sort(
    (a, b) => a.dayOfWeek - b.dayOfWeek || a.periodNumber - b.periodNumber,
  );

  const lines = sorted.map((p) => {
    const sub = subjectById.get(p.subjectId);
    const subjectCol = sub
      ? sub.code
        ? `${sub.name} [${sub.code}]`
        : sub.name
      : "Unknown Subject";
    return [
      weekdayName(p.dayOfWeek, "full"),
      p.periodNumber,
      p.startTime,
      p.endTime,
      subjectCol,
      p.teacherName,
    ]
      .map(csvField)
      .join(",");
  });

  return [ROUTINE_CSV_HEADER, ...lines].join("\r\n");
}
