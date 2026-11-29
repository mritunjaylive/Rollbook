import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  ROUTINE_CSV_HEADER,
  ROUTINE_CSV_TEMPLATE,
  buildRoutineCsv,
  parseCsvText,
  parseRoutineCsv,
} from "./routine-csv.ts";
import type { Period, Subject } from "./types.ts";

describe("parseCsvText (RFC 4180)", () => {
  it("strips UTF-8 BOM, handles CRLF and LF, skips blank lines, and parses quotes", () => {
    const raw =
      "\uFEFF" +
      'a,"b, c","d ""quoted"""\r\n' +
      "\r\n" +
      '1,2,"line1\nline2"\n';
    const rows = parseCsvText(raw);
    assert.deepEqual(rows, [
      ["a", "b, c", 'd "quoted"'],
      ["1", "2", "line1\nline2"],
    ]);
  });
});

describe("parseRoutineCsv", () => {
  it("parses the CIMAGE MCA Sem 3 sample CSV into 33 rows with zero errors", () => {
    const csv = readFileSync("public/templates/cimage_mca_sem3_routine.csv", "utf8");
    const { rows, errors } = parseRoutineCsv(csv);
    assert.deepEqual(errors, []);
    assert.equal(rows.length, 33);
    assert.equal(rows.filter((r) => r.dayOfWeek === 1).length, 5);
    assert.equal(rows.filter((r) => r.dayOfWeek === 2).length, 6);
    assert.equal(rows[0].subjectName, "E-Commerce");
    assert.equal(rows[0].subjectCode, "MCPE-308");
    assert.equal(rows[0].teacherName, "Sonam Singh");

    const uniqueSubjects = new Set(rows.map((r) => r.subjectName.toLowerCase()));
    assert.equal(uniqueSubjects.size, 9);
  });

  it("parses template cleanly", () => {
    const { rows, errors } = parseRoutineCsv(ROUTINE_CSV_TEMPLATE);
    assert.deepEqual(errors, []);
    assert.equal(rows.length, 2);
  });

  it("accepts BOM, CRLF, quoted subject with comma, 12-hour times, and short day names", () => {
    const csv =
      "\uFEFF" +
      " DAY , Period_No , Start_Time , End_Time , Subject , Teacher \r\n" +
      'Mon,1,9:00 AM,1:00 PM,"Algorithms, Data Structures [CS-201]",Dr. Smith\r\n' +
      "Sat,2,12:00 PM,12:50 PM,Cloud Lab,\r\n";
    const { rows, errors } = parseRoutineCsv(csv);
    assert.deepEqual(errors, []);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], {
      line: 2,
      dayOfWeek: 1,
      periodNumber: 1,
      startTime: "09:00",
      endTime: "13:00",
      subjectName: "Algorithms, Data Structures",
      subjectCode: "CS-201",
      teacherName: "Dr. Smith",
    });
    assert.deepEqual(rows[1], {
      line: 3,
      dayOfWeek: 6,
      periodNumber: 2,
      startTime: "12:00",
      endTime: "12:50",
      subjectName: "Cloud Lab",
      subjectCode: null,
      teacherName: "",
    });
  });

  it("rejects wrong header with a clear message", () => {
    const { rows, errors } = parseRoutineCsv("day,period,start,end,subject,teacher\nMonday,1,08:00,09:00,Math,A");
    assert.equal(rows.length, 0);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].line, 1);
    assert.ok(errors[0].message.includes(ROUTINE_CSV_HEADER));
  });

  it("collects all line-numbered errors for invalid rows instead of stopping at the first", () => {
    const csv = [
      ROUTINE_CSV_HEADER,
      "Sunday,1,08:00,09:00,Math,Prof A",         // line 2: Sunday
      "Monday,0,08:00,09:00,Math,Prof A",         // line 3: period_no 0
      "Tuesday,13,08:00,09:00,Math,Prof A",       // line 4: period_no 13
      "Wednesday,1,25:00,09:00,Math,Prof A",      // line 5: bad time
      "Thursday,1,10:00,09:00,Math,Prof A",       // line 6: end before start
      "Friday,1,08:00,09:00,,Prof A",             // line 7: missing subject
      "Saturday,1,08:00,09:00,Physics,Prof B",    // line 8: valid
      "Sat,1,09:00,10:00,Chemistry,Prof C",       // line 9: duplicate (Sat, 1)
    ].join("\n");

    const { rows, errors } = parseRoutineCsv(csv);
    assert.equal(rows.length, 1); // only line 8 is valid
    assert.equal(errors.length, 7);
    assert.deepEqual(
      errors.map((e) => e.line),
      [2, 3, 4, 5, 6, 7, 9],
    );
    assert.equal(errors[0].message, "Sunday is not supported in the routine.");
    assert.ok(errors[6].message.toLowerCase().includes("duplicate"));
  });

  it("rejects more than 200 rows", () => {
    const lines = [ROUTINE_CSV_HEADER];
    for (let i = 0; i < 201; i++) {
      const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][i % 6];
      const period = (Math.floor(i / 6) % 12) + 1;
      lines.push(`${day},${period},08:00,09:00,Sub ${i},Teacher`);
    }
    const { errors } = parseRoutineCsv(lines.join("\n"));
    assert.ok(errors.some((e) => e.message.includes("200") && e.line === 202));
  });

  it("round-trips through buildRoutineCsv -> parseRoutineCsv", () => {
    const subjects: Subject[] = [
      {
        id: "s1",
        semesterId: "sem1",
        name: "Visual Programming",
        code: "MC-303",
        defaultTeacher: "Raju Upadhyay",
        teachers: ["Raju Upadhyay"],
        description: null,
        closed: false,
        originSubjectId: null,
      },
      {
        id: "s2",
        semesterId: "sem1",
        name: 'Cloud, "AWS" & DevOps',
        code: null,
        defaultTeacher: "Murali Manohar",
        teachers: ["Murali Manohar"],
        description: null,
        closed: false,
        originSubjectId: null,
      },
    ];
    const periods: Period[] = [
      {
        id: "p2",
        semesterId: "sem1",
        subjectId: "s2",
        dayOfWeek: 3,
        periodNumber: 2,
        startTime: "10:00",
        endTime: "11:00",
        teacherName: "",
      },
      {
        id: "p1",
        semesterId: "sem1",
        subjectId: "s1",
        dayOfWeek: 1,
        periodNumber: 1,
        startTime: "08:00",
        endTime: "09:00",
        teacherName: "Raju Upadhyay",
      },
    ];

    const exported = buildRoutineCsv(periods, subjects);
    const { rows, errors } = parseRoutineCsv(exported);
    assert.deepEqual(errors, []);
    assert.deepEqual(
      rows.map(({ line: _line, ...rest }) => rest),
      [
        {
          dayOfWeek: 1,
          periodNumber: 1,
          startTime: "08:00",
          endTime: "09:00",
          subjectName: "Visual Programming",
          subjectCode: "MC-303",
          teacherName: "Raju Upadhyay",
        },
        {
          dayOfWeek: 3,
          periodNumber: 2,
          startTime: "10:00",
          endTime: "11:00",
          subjectName: 'Cloud, "AWS" & DevOps',
          subjectCode: null,
          teacherName: "",
        },
      ],
    );
  });
});
