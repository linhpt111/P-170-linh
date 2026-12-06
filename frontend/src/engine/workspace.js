/* The data workspace, run entirely in the browser.
 *
 * Tables live in DuckDB-WASM; the app's records (datasets, folders, queries,
 * notebooks, history) live beside them in the catalog. DuckDB is the source of
 * truth for which tables exist — SQL can create or drop tables directly — so
 * every listing reconciles the catalog against it. */

import { QueryStopped, checkpoint, exec, query, queryStoppable, readFile, scalar, dropFile } from "./duckdb.js";
import { deleteDoc, deleteKind, getDoc, listDocs, newId, now, putDoc } from "./catalog.js";
import { cleanError, ingestFile, literal, quote, safeTableName } from "./ingest.js";
import { headerStats, inspect } from "./stats.js";
import { bareQuery, changesTables, isReadStatement, isSelectLike, splitStatements, statementType } from "./sqlScript.js";
import { writeWorkbook } from "./xlsxWrite.js";

export const USER_ID = "da_analyst";
export const WORKSPACE_ID = "ws-unclassified";
export const DEFAULT_FOLDER_ID = `fld-${WORKSPACE_ID}`;
const MAX_UNPAGED_ROWS = 10_000;
const MAX_SEARCH_COLUMNS = 60;
const HISTORY_LIMIT = 200;
const INTERNAL_PREFIX = "__";

/* ---- tables ------------------------------------------------------------------ */

const NUMERIC = /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT|DOUBLE|REAL|DECIMAL|NUMERIC|INT\d*)/i;
const DATE = /^(DATE|TIMESTAMP|TIME|DATETIME)/i;
const TEXT = /^(VARCHAR|TEXT|STRING|CHAR|BPCHAR|UUID|ENUM)/i;

export function columnKind(type) {
  const value = String(type).trim();
  if (/^BOOL/i.test(value)) return "boolean";
  if (NUMERIC.test(value)) return "numeric";
  if (DATE.test(value)) return "date";
  if (TEXT.test(value)) return "text";
  return "other";
}

export async function listTables() {
  const { rows } = await query(`
    SELECT table_name, 'table' FROM duckdb_tables()
     WHERE schema_name = 'main' AND database_name = current_database() AND NOT internal AND NOT temporary
    UNION ALL
    SELECT view_name, 'view' FROM duckdb_views()
     WHERE schema_name = 'main' AND database_name = current_database() AND NOT internal AND NOT temporary`);
  const tables = rows.filter(([name]) => !name.startsWith(INTERNAL_PREFIX)).map(([name, kind]) => ({ name, kind }));
  const columns = await allColumns();
  return tables.map((table) => ({ ...table, columns: columns.get(table.name) || [] }));
}

async function allColumns() {
  const { rows } = await query(`
    SELECT table_name, column_name, data_type FROM duckdb_columns()
     WHERE schema_name = 'main' AND database_name = current_database()
     ORDER BY table_name, column_index`);
  const byTable = new Map();
  for (const [table, name, type] of rows) {
    if (!byTable.has(table)) byTable.set(table, []);
    byTable.get(table).push({ name, type: String(type), kind: columnKind(type) });
  }
  return byTable;
}

export async function tableColumns(table) {
  const { rows } = await query(`
    SELECT column_name, data_type FROM duckdb_columns()
     WHERE schema_name = 'main' AND database_name = current_database() AND table_name = ${literal(table)}
     ORDER BY column_index`);
  return rows.map(([name, type]) => ({ name, type: String(type), kind: columnKind(type) }));
}

async function rowCount(table) {
  return Number(await scalar(`SELECT count(*) FROM ${quote(table)}`));
}

/* ---- tree --------------------------------------------------------------------- */

export async function tree() {
  const [datasets, savedQueries, notebooks] = await Promise.all([syncDatasets(), listDocs("query"), listDocs("notebook")]);
  return {
    datasets,
    saved_queries: savedQueries,
    notebooks: notebooks.map((notebook) => ({
      id: notebook.id,
      workspace_id: notebook.workspace_id,
      folder_id: notebook.folder_id,
      name: notebook.name,
      cell_count: notebook.cells?.length || 0,
      updated_at: notebook.updated_at,
    })),
  };
}

/* Changes to the set of tables run one at a time. A sync that ran between an
 * import creating its table and recording it would record the table a second
 * time, as if SQL had made it. */
let lock = Promise.resolve();
function exclusive(task) {
  const run = lock.then(task, task);
  lock = run.catch(() => {});
  return run;
}

/* Reconcile the catalog with the tables that actually exist in DuckDB. */
export function syncDatasets() {
  return exclusive(doSync);
}

async function doSync() {
  const known = new Map();
  for (const dataset of await listDocs("dataset")) {
    const key = dataset.table_name.toLowerCase();
    // Two records for one table: keep the first, which has the real origin.
    if (known.has(key)) await deleteDoc("dataset", dataset.id);
    else known.set(key, dataset);
  }
  const tables = await listTables();
  const present = new Set(tables.map((table) => table.name.toLowerCase()));
  for (const [key, dataset] of known) {
    if (!present.has(key)) await deleteDoc("dataset", dataset.id);
  }
  const synced = [];
  for (const table of tables) {
    let rows = 0;
    try {
      rows = await rowCount(table.name);
    } catch {
      rows = 0;
    }
    let dataset = known.get(table.name.toLowerCase());
    if (!dataset) {
      const stamp = now();
      dataset = await putDoc("dataset", {
        id: newId("ds"),
        user_id: USER_ID,
        workspace_id: WORKSPACE_ID,
        folder_id: null,
        name: table.name,
        table_name: table.name,
        source_type: "sql",
        source_label: table.kind === "table" ? "Created with SQL" : "SQL view",
        source_meta: { kind: table.kind },
        row_count: rows,
        column_count: table.columns.length,
        size_bytes: 0,
        columns: table.columns,
        created_at: stamp,
        updated_at: stamp,
      });
    } else if (dataset.row_count !== rows || JSON.stringify(dataset.columns) !== JSON.stringify(table.columns) || dataset.table_name !== table.name) {
      dataset = await putDoc("dataset", {
        ...dataset,
        table_name: table.name,
        row_count: rows,
        column_count: table.columns.length,
        columns: table.columns,
        updated_at: now(),
      });
    }
    synced.push(dataset);
  }
  return synced.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function getDataset(datasetId) {
  const dataset = await getDoc("dataset", datasetId);
  if (!dataset) throw new Error("Dataset not found.");
  return dataset;
}

/* ---- importing --------------------------------------------------------------------- */

/* Load a File, Blob or bytes as new tables and record them as datasets. */
export function importSource(options) {
  return exclusive(() => importSourceNow(options));
}

async function importSourceNow({ source, fileName, folderId = null, sourceType = "file", sourceLabel, sourceMeta = {} }) {
  const existing = (await listTables()).map((table) => table.name);
  const size = source instanceof Uint8Array ? source.byteLength : source.size;
  const created = await ingestFile({ source, fileName, existing });
  const datasets = [];
  for (const item of created) {
    datasets.push(
      await register({
        table: item.table,
        name: item.label,
        folderId,
        sourceType,
        sourceLabel: sourceLabel || fileName,
        sourceMeta: item.sheet ? { ...sourceMeta, sheet: item.sheet } : sourceMeta,
        size,
      }),
    );
  }
  await checkpoint();
  return datasets;
}

export async function importFiles(files, folderId) {
  const datasets = [];
  for (const file of Array.from(files)) {
    datasets.push(...(await importSource({ source: file, fileName: file.name, folderId })));
  }
  return datasets;
}

async function register({ table, name, folderId, sourceType, sourceLabel, sourceMeta, size }) {
  const columns = await tableColumns(table);
  const stamp = now();
  return putDoc("dataset", {
    id: newId("ds"),
    user_id: USER_ID,
    workspace_id: WORKSPACE_ID,
    folder_id: folderId && folderId !== DEFAULT_FOLDER_ID ? folderId : null,
    name,
    table_name: table,
    source_type: sourceType,
    source_label: sourceLabel,
    source_meta: sourceMeta || {},
    row_count: await rowCount(table),
    column_count: columns.length,
    size_bytes: size || 0,
    columns,
    created_at: stamp,
    updated_at: stamp,
  });
}

/* ---- samples ---------------------------------------------------------------------- */

const SAMPLES_BASE = `${import.meta.env.BASE_URL || "/"}samples/`;

export async function listSamples() {
  const response = await fetch(`${SAMPLES_BASE}index.json`);
  if (!response.ok) return [];
  return response.json();
}

export async function importSample(sampleId, folderId) {
  const sample = (await listSamples()).find((item) => item.id === sampleId);
  if (!sample) throw new Error("Sample dataset not found.");
  const response = await fetch(`${SAMPLES_BASE}${sample.path}`);
  if (!response.ok) throw new Error(`Could not load the sample (${response.status}).`);
  const blob = await response.blob();
  const [dataset] = await importSource({
    source: blob,
    fileName: sample.file_name,
    folderId,
    sourceType: "sample",
    sourceLabel: `Sample · ${sample.name}`,
    sourceMeta: { sample_id: sampleId },
  });
  return dataset;
}

/* ---- editing ------------------------------------------------------------------------ */

export function updateDataset(datasetId, body) {
  return exclusive(() => updateDatasetNow(datasetId, body));
}

async function updateDatasetNow(datasetId, body) {
  const dataset = await getDataset(datasetId);
  const updates = { updated_at: now() };
  if (Object.prototype.hasOwnProperty.call(body, "folder_id")) {
    updates.folder_id = body.folder_id && body.folder_id !== DEFAULT_FOLDER_ID ? body.folder_id : null;
  }
  const name = body.name?.trim();
  if (name && name !== dataset.name) {
    const tables = await listTables();
    const kind = tables.find((table) => table.name === dataset.table_name)?.kind || "table";
    const others = tables.map((table) => table.name).filter((table) => table !== dataset.table_name);
    const newTable = safeTableName(name, others);
    if (newTable !== dataset.table_name) {
      await exec(`ALTER ${kind === "view" ? "VIEW" : "TABLE"} ${quote(dataset.table_name)} RENAME TO ${quote(newTable)}`);
    }
    updates.name = name;
    updates.table_name = newTable;
  }
  const saved = await putDoc("dataset", { ...dataset, ...updates });
  await checkpoint();
  return saved;
}

export function deleteDataset(datasetId) {
  return exclusive(() => deleteDatasetNow(datasetId));
}

async function deleteDatasetNow(datasetId) {
  const dataset = await getDataset(datasetId);
  const kind = (await listTables()).find((table) => table.name === dataset.table_name)?.kind;
  if (kind === "view") await exec(`DROP VIEW IF EXISTS ${quote(dataset.table_name)}`);
  else if (kind === "table") await exec(`DROP TABLE IF EXISTS ${quote(dataset.table_name)}`);
  await deleteDoc("dataset", datasetId);
  await checkpoint();
  return { deleted: true };
}

/* ---- browsing ------------------------------------------------------------------------ */

/* The characters (lower case) the text form of a value of `type` can hold, or null when it can
 * hold any. DuckDB writes numbers, dates and times with these alone, counting "inf", "nan",
 * "infinity" and " (BC)". Casting a column to text for the search costs more than the match
 * itself, so a column whose text cannot contain the term is left out: same rows, less work. */
const INTEGER_TYPE = /^U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)$/;
function textAlphabet(type) {
  const name = String(type).toUpperCase();
  if (INTEGER_TYPE.test(name)) return "0123456789-";
  if (name.startsWith("DECIMAL")) return "0123456789-.";
  if (name === "FLOAT" || name === "DOUBLE" || name === "REAL") return "0123456789-.e+infa";
  if (name === "DATE" || name.startsWith("TIMESTAMP") || name.startsWith("TIME")) return "0123456789-:. +()bcinfty";
  if (name === "BOOLEAN") return "truefals";
  if (name === "UUID") return "0123456789abcdef-";
  return null;
}

/* Whether `CAST(column AS VARCHAR) ILIKE '%term%'` can be true; % and _ match anything. */
export function canContain(type, term) {
  const alphabet = textAlphabet(type);
  return !alphabet || [...term.toLowerCase()].every((char) => char === "%" || char === "_" || alphabet.includes(char));
}

export async function rows(datasetId, { offset = 0, limit = 1000, sort, direction, search }) {
  const dataset = await getDataset(datasetId);
  const columns = await tableColumns(dataset.table_name);
  if (!columns.length) throw new Error("The table behind this dataset no longer exists.");
  const names = new Set(columns.map((column) => column.name));
  let where = "";
  const term = search?.trim();
  if (term) {
    const pattern = literal(`%${term}%`);
    const searched = columns.filter((column) => canContain(column.type, term)).slice(0, MAX_SEARCH_COLUMNS);
    where = searched.length ? ` WHERE ${searched.map((column) => `CAST(${quote(column.name)} AS VARCHAR) ILIKE ${pattern}`).join(" OR ")}` : " WHERE false";
  }
  const order = sort && names.has(sort) ? ` ORDER BY ${quote(sort)} ${direction === "desc" ? "DESC" : "ASC"} NULLS LAST` : "";
  const table = quote(dataset.table_name);
  const total = Number(await scalar(`SELECT count(*) FROM ${table}${where}`));
  const page = await query(`SELECT * FROM ${table}${where}${order} LIMIT ${Number(limit)} OFFSET ${Number(offset)}`);
  return { dataset_id: datasetId, columns, rows: page.rows, total_rows: total, offset, limit };
}

export async function columnStats(datasetId) {
  const dataset = await getDataset(datasetId);
  return headerStats(dataset.table_name, await tableColumns(dataset.table_name));
}

export async function inspectDataset(datasetId) {
  const dataset = await getDataset(datasetId);
  return inspect(dataset, await tableColumns(dataset.table_name));
}

/* ---- SQL ----------------------------------------------------------------------------- */

export class QueryError extends Error {}

/* Run a script; page through the result of its last statement. */
/* `timeoutMs` and `signal` stop a query that runs too long or is no longer wanted
 * (the assistant uses both); the editor runs without a time limit. */
export async function runQuery({ sql, offset = 0, limit = 1000, source = "editor", record_history: recordHistory = true, timeoutMs = 0, signal }) {
  const started = performance.now();
  let result;
  try {
    result = await execute(sql, offset, limit, { timeoutMs, signal });
  } catch (error) {
    if (error instanceof QueryStopped) {
      if (recordHistory) await remember({ sql, status: "error", error: error.message, row_count: 0, elapsed_ms: Math.round(performance.now() - started), source });
      throw error;
    }
    const message = error instanceof QueryError ? error.message : cleanError(error);
    if (recordHistory) await remember({ sql, status: "error", error: message, row_count: 0, elapsed_ms: Math.round(performance.now() - started), source });
    throw new QueryError(message);
  }
  result.elapsed_ms = Math.round(performance.now() - started);
  if (recordHistory) await remember({ sql, status: "success", row_count: result.total_rows, elapsed_ms: result.elapsed_ms, source });
  if (result.tables_changed) await checkpoint();
  return result;
}

async function execute(sql, offset, limit, stopping) {
  const statements = splitStatements(sql);
  if (!statements.length) throw new QueryError("There is no SQL statement to run.");
  // With a time limit or a stop signal every step can be cancelled; otherwise the plain calls are used.
  const stoppable = Boolean(stopping.timeoutMs || stopping.signal);
  const run = (text) => (stoppable ? queryStoppable(text, { connection: "user", ...stopping }) : query(text, "user"));
  for (const statement of statements.slice(0, -1)) await run(statement);
  const last = bareQuery(statements[statements.length - 1]);
  const kind = statementType(last);
  let columns = [];
  let rows = [];
  let total = 0;
  let done = false;
  if (isSelectLike(last)) {
    try {
      total = Number((await run(`SELECT count(*) FROM (${last})`)).rows[0][0]);
      const page = await run(`SELECT * FROM (${last}) LIMIT ${Number(limit)} OFFSET ${Number(offset)}`);
      columns = describe(page.columns);
      rows = page.rows;
      done = true;
    } catch (error) {
      // A stopped query is final; any other failure gets one plain run below for a clean error.
      if (error instanceof QueryStopped) throw error;
      done = false;
    }
  }
  if (!done) {
    const result = await run(last);
    columns = describe(result.columns);
    const kept = result.rows.slice(0, Math.min(offset + limit, MAX_UNPAGED_ROWS));
    total = kept.length;
    rows = kept.slice(offset, offset + limit);
  }
  const changed = changesTables(statements);
  let message = null;
  const isWrite = !isReadStatement(last);
  if (isWrite && (!rows.length || (columns.length === 1 && columns[0].name === "Count"))) {
    message = `${kind.charAt(0)}${kind.slice(1).toLowerCase()} statement executed.`;
    if (columns.length === 1 && columns[0].name === "Count" && rows.length === 1) {
      message = `${message.slice(0, -1)} (${rows[0][0]} rows).`;
      columns = [];
      rows = [];
      total = 0;
    }
  }
  return {
    columns,
    rows,
    total_rows: total,
    offset,
    limit,
    elapsed_ms: 0,
    statement_type: kind,
    statements_executed: statements.length,
    message,
    tables_changed: changed,
  };
}

function describe(columns) {
  return columns.map((column) => ({ name: column.name, type: column.type, kind: columnKind(column.type) }));
}

export function saveQueryAsTable(body) {
  return exclusive(() => saveQueryAsTableNow(body));
}

async function saveQueryAsTableNow({ sql, name, folder_id: folderId }) {
  const statements = splitStatements(sql);
  if (statements.length !== 1 || !isReadStatement(statements[0])) throw new Error("Save as table needs exactly one SELECT query.");
  const existing = (await listTables()).map((table) => table.name);
  const table = safeTableName(name, existing);
  const select = bareQuery(statements[0]);
  try {
    await exec(`CREATE TABLE ${quote(table)} AS ${select}`, "user");
  } catch (error) {
    throw new Error(cleanError(error));
  }
  const dataset = await register({ table, name: name.trim(), folderId, sourceType: "query", sourceLabel: "Saved query result", sourceMeta: { sql: select }, size: 0 });
  await checkpoint();
  return dataset;
}

/* ---- history -------------------------------------------------------------------------- */

async function remember(entry) {
  const record = { id: newId("qh"), user_id: USER_ID, workspace_id: WORKSPACE_ID, error: null, ...entry, created_at: now() };
  await putDoc("history", record);
  const history = await listDocs("history");
  for (const old of history.slice(0, Math.max(0, history.length - HISTORY_LIMIT))) await deleteDoc("history", old.id);
}

export async function queryHistory() {
  return (await listDocs("history")).reverse();
}

export async function clearHistory() {
  await deleteKind("history");
  return { cleared: true };
}

/* ---- saved queries and notebooks ---------------------------------------------------------- */

export async function saveQuery({ id, name, sql, folder_id: folderId }) {
  const existing = id ? await getDoc("query", id) : null;
  const stamp = now();
  return putDoc("query", {
    id: existing?.id || newId("sq"),
    user_id: USER_ID,
    workspace_id: WORKSPACE_ID,
    folder_id: folderId === undefined ? existing?.folder_id ?? null : folderId && folderId !== DEFAULT_FOLDER_ID ? folderId : null,
    name: name.trim(),
    sql,
    created_at: existing?.created_at || stamp,
    updated_at: stamp,
  });
}

export async function deleteSavedQuery(queryId) {
  await deleteDoc("query", queryId);
  return { deleted: true };
}

export async function fetchNotebook(notebookId) {
  const notebook = await getDoc("notebook", notebookId);
  if (!notebook) throw new Error("Notebook not found.");
  return notebook;
}

export async function saveNotebook({ id, name, cells = [], folder_id: folderId }) {
  const existing = id ? await getDoc("notebook", id) : null;
  const stamp = now();
  return putDoc("notebook", {
    id: existing?.id || newId("nb"),
    user_id: USER_ID,
    workspace_id: WORKSPACE_ID,
    folder_id: folderId === undefined ? existing?.folder_id ?? null : folderId && folderId !== DEFAULT_FOLDER_ID ? folderId : null,
    name: name.trim(),
    cells,
    created_at: existing?.created_at || stamp,
    updated_at: stamp,
  });
}

export async function deleteNotebook(notebookId) {
  await deleteDoc("notebook", notebookId);
  return { deleted: true };
}

/* ---- folders ----------------------------------------------------------------------------- */

async function ensureDefaultFolder() {
  if (!(await getDoc("folder", DEFAULT_FOLDER_ID))) {
    const stamp = now();
    await putDoc("folder", { id: DEFAULT_FOLDER_ID, workspace_id: WORKSPACE_ID, name: "General", is_default: true, created_at: stamp, updated_at: stamp });
  }
}

export async function listFolders() {
  await ensureDefaultFolder();
  const folders = await listDocs("folder");
  return folders.sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.created_at.localeCompare(b.created_at));
}

async function checkNameFree(name, except) {
  const taken = (await listFolders()).some((folder) => folder.id !== except && folder.name.toLowerCase() === name.toLowerCase());
  if (taken) throw new Error(`A folder named "${name}" already exists.`);
}

export async function createFolder(name) {
  const clean = String(name || "").trim();
  if (!clean) throw new Error("Give the folder a name.");
  await checkNameFree(clean);
  const stamp = now();
  return putDoc("folder", { id: newId("fld"), workspace_id: WORKSPACE_ID, name: clean, is_default: false, created_at: stamp, updated_at: stamp });
}

export async function renameFolder(folderId, name) {
  const folder = await getDoc("folder", folderId);
  if (!folder) throw new Error("Folder not found.");
  if (folder.is_default) throw new Error("The default folder cannot be renamed.");
  const clean = String(name || "").trim();
  if (!clean) throw new Error("Give the folder a name.");
  await checkNameFree(clean, folderId);
  return putDoc("folder", { ...folder, name: clean, updated_at: now() });
}

/* Delete a folder; its tables, notebooks and queries go back to the default one. */
export async function deleteFolder(folderId) {
  const folder = await getDoc("folder", folderId);
  if (!folder) throw new Error("Folder not found.");
  if (folder.is_default) throw new Error("The default folder cannot be deleted.");
  for (const kind of ["dataset", "notebook", "query"]) {
    for (const doc of await listDocs(kind)) {
      if (doc.folder_id === folderId) await putDoc(kind, { ...doc, folder_id: null });
    }
  }
  await deleteDoc("folder", folderId);
  return { deleted: true };
}

/* ---- exporting ------------------------------------------------------------------------------ */

const MIME = { csv: "text/csv", json: "application/json", parquet: "application/vnd.apache.parquet", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };

/* The result of a SELECT as a downloadable Blob. */
export async function exportSelect(select, format = "csv") {
  if (format === "xlsx") {
    const result = await query(`${select} LIMIT 1000000`);
    return new Blob([await writeWorkbook(result.columns.map((column) => column.name), result.rows)], { type: MIME.xlsx });
  }
  const options = { csv: "FORMAT csv, HEADER true", json: "FORMAT json, ARRAY true", parquet: "FORMAT parquet" }[format];
  if (!options) throw new Error(`Unknown export format: ${format}`);
  const target = `export_${Date.now().toString(36)}.${format}`;
  try {
    await exec(`COPY (${select}) TO ${literal(target)} (${options})`);
    return new Blob([await readFile(target)], { type: MIME[format] });
  } finally {
    await dropFile(target);
  }
}

export async function exportDataset(datasetId, format) {
  const dataset = await getDataset(datasetId);
  return { blob: await exportSelect(`SELECT * FROM ${quote(dataset.table_name)}`, format), filename: `${dataset.table_name}.${format}` };
}

export async function exportQuery(sql, format = "csv") {
  const statements = splitStatements(sql);
  if (!statements.length) throw new Error("There is no SQL statement to export.");
  const last = bareQuery(statements[statements.length - 1]);
  if (!isSelectLike(last)) throw new Error("Only the result of a SELECT can be downloaded.");
  return exportSelect(`SELECT * FROM (${last})`, format);
}
