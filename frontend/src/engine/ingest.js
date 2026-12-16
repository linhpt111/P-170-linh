/* Turning files into tables: one table per file, one per sheet for a workbook. */

import { dropFile, exec, registerFile } from "./duckdb.js";
import { readWorkbook } from "./xlsx.js";

export const SUPPORTED_FILE = /\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx|csv\.gz|tsv\.gz|json\.gz|jsonl\.gz)$/i;
const JSON_FILE = /\.(json|jsonl|ndjson)(\.gz)?$/i;
const INTERNAL_PREFIX = "__";

export function quote(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

export function literal(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/* A readable identifier for a file or dataset name, unique among `existing`.
 * Accents are folded rather than dropped ("Dữ liệu" becomes "Du_lieu"), and
 * names are compared case-insensitively, as DuckDB identifiers are. */
export function safeTableName(displayName, existing) {
  let stem = displayName.trim().replace(/\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx|gz|zst)$/i, "");
  stem = stem.replace(/\.(csv|tsv|txt|json|jsonl|ndjson|parquet)$/i, "");
  const folded = stem.replace(/đ/g, "d").replace(/Đ/g, "D").normalize("NFKD").replace(/[̀-ͯ]/g, "");
  let base = folded.replace(/[^0-9A-Za-z_]+/g, "_").replace(/^_+|_+$/g, "") || "table";
  if (/^\d/.test(base)) base = `t_${base}`;
  base = base.slice(0, 60);
  const taken = new Set(Array.from(existing, (name) => name.toLowerCase()));
  let candidate = base;
  let counter = 2;
  while (taken.has(candidate.toLowerCase()) || candidate.startsWith(INTERNAL_PREFIX)) {
    candidate = `${base}_${counter}`;
    counter += 1;
  }
  return candidate;
}

/* DuckDB's message without the SQL excerpt and the pages of sniffer settings. */
export function cleanError(error) {
  let text = String(error?.message || error).trim();
  // A query read in steps (the assistant's) reports its error as JSON; take DuckDB's message out of it.
  if (text.startsWith("{")) {
    try {
      const reported = JSON.parse(text);
      if (reported?.exception_message) text = `${reported.exception_type ? `${reported.exception_type} Error: ` : ""}${reported.exception_message}`.trim();
    } catch {
      // Not JSON after all: keep the text as it is.
    }
  }
  const head = text.includes("\n\nLINE") ? text.split("\n\nLINE")[0] : text;
  return head.split("\n").slice(0, 2).join(" ").trim();
}

/* Create `table` from a file DuckDB can see as `path`. */
export async function createTableFrom(table, path, fileName) {
  const source = literal(path);
  let readers;
  if (JSON_FILE.test(fileName)) {
    readers = [`read_json_auto(${source})`, `read_json_auto(${source}, format='newline_delimited')`];
  } else if (/\.parquet$/i.test(fileName)) {
    readers = [`read_parquet(${source})`];
  } else {
    readers = [
      `read_csv(${source}, auto_detect=true)`,
      `read_csv(${source}, auto_detect=true, sample_size=-1)`,
      `read_csv(${source}, auto_detect=true, all_varchar=true)`,
      // Files saved by older spreadsheet tools are often Latin-1, not UTF-8.
      `read_csv(${source}, auto_detect=true, encoding='latin-1')`,
    ];
  }
  // The first reader's complaint describes the file; later ones only say why a looser reading failed too.
  let firstError = null;
  for (const reader of readers) {
    try {
      await exec(`CREATE TABLE ${quote(table)} AS SELECT * FROM ${reader}`);
      return;
    } catch (error) {
      firstError = firstError || error;
      await exec(`DROP TABLE IF EXISTS ${quote(table)}`).catch(() => {});
    }
  }
  throw new Error(`Could not read ${fileName}: ${cleanError(firstError)}`);
}

let staged = 0;
function stagePath(fileName) {
  staged += 1;
  const extension = (/(\.[a-z]+(\.gz)?)$/i.exec(fileName) || [".csv"])[0].toLowerCase();
  return `stage_${Date.now().toString(36)}_${staged}${extension}`;
}

/* Load one file (a File, a Blob or bytes) into new tables.
 * Returns [{ table, label, sheet }] in creation order. */
export async function ingestFile({ source, fileName, existing }) {
  if (!SUPPORTED_FILE.test(fileName)) {
    throw new Error(`'${fileName}' is not a supported file. Use CSV, TSV, JSON, Parquet or Excel (.xlsx).`);
  }
  const size = source instanceof Uint8Array ? source.byteLength : source.size;
  if (!size) throw new Error(`'${fileName}' is empty.`);
  const taken = new Set(existing);
  const created = [];

  if (/\.xlsx$/i.test(fileName)) {
    const buffer = source instanceof Uint8Array ? source : new Uint8Array(await source.arrayBuffer());
    let sheets;
    try {
      sheets = await readWorkbook(buffer);
    } catch (error) {
      throw new Error(`Could not open the workbook: ${error.message}`);
    }
    if (!sheets.length) throw new Error(`'${fileName}' has no sheets with data.`);
    const stem = fileName.replace(/\.xlsx$/i, "");
    for (const sheet of sheets) {
      const single = sheets.length === 1;
      const table = safeTableName(single ? stem : `${stem}_${sheet.name}`, taken);
      const path = stagePath(`${table}.csv`);
      await registerFile(path, new TextEncoder().encode(sheet.csv));
      try {
        await createTableFrom(table, path, `${fileName}.csv`);
      } finally {
        await dropFile(path);
      }
      taken.add(table);
      created.push({ table, label: single ? fileName : `${fileName} / ${sheet.name}`, sheet: sheet.name });
    }
    return created;
  }

  const table = safeTableName(fileName, taken);
  const path = stagePath(fileName);
  const handle = source instanceof Uint8Array || source instanceof File ? source : new File([source], fileName);
  await registerFile(path, handle);
  try {
    await createTableFrom(table, path, fileName);
  } finally {
    await dropFile(path);
  }
  created.push({ table, label: fileName, sheet: null });
  return created;
}
