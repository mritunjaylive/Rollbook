import type { Sql } from "../db.ts";

const IDENT_RE = /^[a-z_][a-z0-9_]*$/;

export async function bulkInsert(
  sql: Sql,
  table: string,
  columns: readonly string[],
  rows: readonly (readonly unknown[])[],
  options: { chunk?: number; onConflict?: string } = {},
): Promise<void> {
  if (rows.length === 0) return;
  if (!IDENT_RE.test(table)) throw new Error(`Invalid table name: ${table}`);
  for (const col of columns) {
    if (!IDENT_RE.test(col)) throw new Error(`Invalid column name: ${col}`);
  }

  const maxChunk = Math.max(1, Math.floor(30_000 / Math.max(1, columns.length)));
  const chunkSize = Math.min(options.chunk ?? 500, maxChunk);
  const colsSql = columns.join(", ");
  const conflictSql = options.onConflict ? ` ${options.onConflict}` : "";

  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const batch = rows.slice(offset, offset + chunkSize);
    const params: unknown[] = [];
    const tuples: string[] = [];

    for (const row of batch) {
      if (row.length !== columns.length) {
        throw new Error(`Row width (${row.length}) does not match columns (${columns.length})`);
      }
      const placeholders: string[] = [];
      for (const val of row) {
        params.push(val);
        placeholders.push(`$${params.length}`);
      }
      tuples.push(`(${placeholders.join(", ")})`);
    }

    const text = `insert into ${table} (${colsSql}) values ${tuples.join(", ")}${conflictSql}`;
    await sql.query(text, params);
  }
}
