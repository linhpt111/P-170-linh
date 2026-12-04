/* The browser's DuckDB: one database for the whole app.
 *
 * The database file lives in the origin private file system (OPFS), so tables
 * survive a reload and never leave the machine. When OPFS cannot be used (an
 * older browser, or another tab already holds the file) the app falls back to
 * an in-memory database and says so.
 *
 * Two connections share the database: `app` for the app's own reads and
 * writes, `user` for SQL the analyst types, so a BEGIN left open in the
 * editor cannot swallow the app's bookkeeping.
 *
 * DuckDB-WASM drops, without rejecting, every request in flight when its
 * worker reports an error, and the callers would wait forever. Every call
 * here therefore also waits on the worker failing: if it does, the calls fail
 * with a message, the worker is stopped and the next call starts a new one
 * from the file in OPFS. */

import * as duckdb from "@duckdb/duckdb-wasm";
import { DataType, Table, util as arrowUtil } from "apache-arrow";
import mvpWasm from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import mvpWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import ehWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import ehWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";

const DATABASE_PATH = "opfs://vdagent.duckdb";
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

let opening = null;
let current = null;

/* What the engine is doing, for the interface: "idle" before first use,
 * "starting" while the WebAssembly module downloads and the database opens
 * (`progress` from 0 to 1 once the download size is known), "ready", or
 * "failed" with the reason in `error`. */
let status = { state: "idle", progress: null, error: null };
const listeners = new Set();

function setStatus(next) {
  status = { ...status, ...next };
  for (const listener of listeners) listener(status);
}

export function engineStatus() {
  return status;
}

export function onEngineStatus(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/* The shared database, opened on first use. */
export function database() {
  if (!opening) {
    setStatus({ state: "starting", progress: null, error: null });
    opening = open().then(
      (handle) => {
        setStatus({ state: "ready", progress: 1 });
        return handle;
      },
      (error) => {
        opening = null;
        setStatus({ state: "failed", error: error.message });
        throw error;
      },
    );
  }
  return opening;
}

/* Run `task(handle)`, failing instead of waiting forever if the worker dies meanwhile. */
export async function withDatabase(task) {
  const handle = await database();
  return Promise.race([task(handle), handle.failed]);
}

/* A promise that rejects when the worker reports an error. */
function watchWorker(worker) {
  let fail;
  const failed = new Promise((_, reject) => {
    fail = reject;
  });
  failed.catch(() => {});
  worker.addEventListener("error", (event) => {
    fail(new Error(`The data engine stopped (${event.message || "its worker failed"}). Try again: tables saved in this browser are kept.`));
  });
  return failed;
}

async function instantiate() {
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    eh: { mainModule: ehWasm, mainWorker: ehWorker },
  });
  const worker = new Worker(bundle.mainWorker);
  const failed = watchWorker(worker);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  try {
    await Promise.race([
      db.instantiate(bundle.mainModule, bundle.pthreadWorker, ({ bytesLoaded, bytesTotal }) => {
        if (bytesTotal > 0) setStatus({ progress: Math.min(1, bytesLoaded / bytesTotal) });
      }),
      failed,
    ]);
  } catch (error) {
    worker.terminate();
    throw new Error(`The data engine could not start: ${error.message}`);
  }
  return { db, worker, failed };
}

let restarted = false;

async function open() {
  // A worker stopped a moment ago may still hold the file, so a restart tries twice.
  for (let attempt = 0; attempt < (restarted ? 2 : 1); attempt += 1) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 500));
    const instance = await instantiate();
    try {
      await Promise.race([instance.db.open({ path: DATABASE_PATH, accessMode: duckdb.DuckDBAccessMode.READ_WRITE }), instance.failed]);
      return connect(instance, true);
    } catch {
      // A failed open can leave the instance half-initialised; start clean.
      instance.worker.terminate();
    }
  }
  const instance = await instantiate();
  await Promise.race([instance.db.open({ path: ":memory:" }), instance.failed]);
  return connect(instance, false);
}

async function connect({ db, worker, failed }, persistent) {
  const app = await Promise.race([db.connect(), failed]);
  const user = await Promise.race([db.connect(), failed]);
  const handle = { db, worker, app, user, persistent, failed };
  current = handle;
  failed.catch((error) => {
    // Release the database file, so the next call can open it in a new worker.
    worker.terminate();
    if (current !== handle) return;
    current = null;
    opening = null;
    restarted = true;
    setStatus({ state: "failed", error: error.message });
  });
  return handle;
}

/* Run SQL on the app connection and return { columns, rows } as plain JSON. */
export async function query(sql, connection = "app") {
  return withDatabase(async (handle) => fromArrow(await handle[connection].query(sql)));
}

/* Run SQL for its effect. */
export async function exec(sql, connection = "app") {
  await withDatabase((handle) => handle[connection].query(sql));
}

/* A query stopped before it finished: by its time limit, or by the analyst. */
export class QueryStopped extends Error {
  constructor(reason, timeoutMs) {
    super(
      reason === "timeout"
        ? `The query ran longer than ${Math.round(timeoutMs / 1000)} s and was stopped. Narrow it (a filter, fewer columns, a LIMIT) or run it in the SQL editor.`
        : "Stopped.",
    );
    // An analyst's stop reads as an abort, as a stopped model reply does.
    this.name = reason === "timeout" ? "QueryStopped" : "AbortError";
    this.reason = reason;
  }
}

/* Run SQL that can be stopped after `timeoutMs` or when `signal` aborts. The
 * query runs as a pending query that the page polls step by step, so a cancel
 * request gets between the steps even on the single-threaded build. */
export async function queryStoppable(sql, { connection = "user", timeoutMs = 0, signal } = {}) {
  if (signal?.aborted) throw new QueryStopped("abort");
  return withDatabase(async (handle) => {
    const conn = handle[connection];
    let stopped = null;
    const stop = (reason) => {
      if (stopped) return;
      stopped = reason;
      conn.cancelSent().catch(() => {});
    };
    const timer = timeoutMs ? setTimeout(() => stop("timeout"), timeoutMs) : null;
    const onAbort = () => stop("abort");
    signal?.addEventListener("abort", onAbort);
    try {
      const reader = await conn.send(sql, true);
      if (stopped) throw new QueryStopped(stopped, timeoutMs);
      const batches = [];
      for await (const batch of reader) {
        if (stopped) throw new QueryStopped(stopped, timeoutMs);
        batches.push(batch);
      }
      return fromArrow(batches.length ? new Table(batches) : new Table(reader.schema));
    } catch (error) {
      if (stopped) throw new QueryStopped(stopped, timeoutMs);
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  });
}

/* The first column of the first row, or null. */
export async function scalar(sql, connection = "app") {
  const { rows } = await query(sql, connection);
  return rows.length ? rows[0][0] : null;
}

/* Flush the write-ahead log into the database file, so a closed tab loses nothing. */
export async function checkpoint() {
  try {
    await withDatabase((handle) => (handle.persistent ? handle.app.query("CHECKPOINT") : null));
  } catch {
    // A checkpoint can fail while a transaction is open; the next one catches up.
  }
}

/* Make a browser File (read lazily) or bytes visible to SQL under `name`. */
export async function registerFile(name, source) {
  await withDatabase(({ db }) =>
    source instanceof Uint8Array
      ? db.registerFileBuffer(name, source)
      : db.registerFileHandle(name, source, duckdb.DuckDBDataProtocol.BROWSER_FILEREADER, true),
  );
}

export async function dropFile(name) {
  await withDatabase(({ db }) => db.dropFile(name)).catch(() => {});
}

/* Bytes of a file DuckDB wrote (COPY ... TO 'name'). */
export async function readFile(name) {
  return withDatabase(({ db }) => db.copyFileToBuffer(name));
}

export async function isPersistent() {
  return (await database()).persistent;
}

/* ---- Arrow to JSON ----------------------------------------------------------- */

export function fromArrow(table) {
  const fields = table.schema.fields;
  const vectors = fields.map((_, index) => table.getChildAt(index));
  const rows = new Array(table.numRows);
  for (let row = 0; row < table.numRows; row += 1) {
    rows[row] = vectors.map((vector, index) => toJson(vector.get(row), fields[index].type));
  }
  return { columns: fields.map((field) => ({ name: field.name, type: arrowTypeName(field.type) })), rows };
}

function toJson(value, type) {
  if (value === null || value === undefined) return null;
  if (DataType.isTime(type)) return timeOfDay(value, type.unit);
  if (typeof value === "bigint") return bigintToJson(value);
  if (typeof value === "number") {
    if (DataType.isDate(type)) return new Date(value).toISOString().slice(0, 10);
    if (DataType.isTimestamp(type)) return isoTimestamp(value);
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (DataType.isDecimal(type)) return decimalToJson(value, type.scale);
  if (value instanceof Date) return isoTimestamp(value.getTime());
  if (value instanceof Uint8Array) return `<${value.length} bytes>`;
  if (typeof value.toJSON === "function") return normalise(value.toJSON());
  if (Array.isArray(value)) return value.map((item) => normalise(item));
  return String(value);
}

function normalise(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return bigintToJson(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(normalise);
  if (typeof value === "object") {
    if (typeof value.toJSON === "function") return normalise(value.toJSON());
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalise(item)]));
  }
  return value;
}

/* Arrow hands decimals over unscaled; place the point, then keep a number when
   it is exact enough. */
function decimalToJson(value, scale) {
  const raw = arrowUtil.bigNumToBigInt(value);
  const negative = raw < 0n;
  let digits = (negative ? -raw : raw).toString();
  if (scale > 0) {
    digits = digits.padStart(scale + 1, "0");
    digits = `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  }
  const text = `${negative ? "-" : ""}${digits}`;
  const number = Number(text);
  return Number.isFinite(number) && Math.abs(number) <= MAX_SAFE ? number : text;
}

function bigintToJson(value) {
  return value <= BigInt(MAX_SAFE) && value >= BigInt(-MAX_SAFE) ? Number(value) : value.toString();
}

/* TIME arrives as a count of seconds, ms, µs or ns since midnight (Arrow's unit 0–3). */
function timeOfDay(value, unit) {
  const perSecond = [1, 1e3, 1e6, 1e9][unit] ?? 1e6;
  const seconds = Number(value) / perSecond;
  const whole = Math.floor(seconds);
  const pad = (part) => String(part).padStart(2, "0");
  const fraction = seconds - whole;
  const text = `${pad(Math.floor(whole / 3600))}:${pad(Math.floor((whole % 3600) / 60))}:${pad(whole % 60)}`;
  return fraction ? `${text}${fraction.toFixed(3).slice(1)}` : text;
}

function isoTimestamp(ms) {
  const text = new Date(ms).toISOString();
  return text.endsWith(".000Z") ? text.slice(0, 19) : text.slice(0, 23);
}

/* A DuckDB-style name for an Arrow type, for results whose SQL types are unknown. */
function arrowTypeName(type) {
  if (DataType.isBool(type)) return "BOOLEAN";
  if (DataType.isInt(type)) return { 8: "TINYINT", 16: "SMALLINT", 32: "INTEGER", 64: "BIGINT" }[type.bitWidth] || "BIGINT";
  if (DataType.isFloat(type)) return type.precision === 2 ? "DOUBLE" : "FLOAT";
  if (DataType.isDecimal(type)) return `DECIMAL(${type.precision},${type.scale})`;
  if (DataType.isUtf8(type) || DataType.isLargeUtf8?.(type)) return "VARCHAR";
  if (DataType.isDate(type)) return "DATE";
  if (DataType.isTimestamp(type)) return "TIMESTAMP";
  if (DataType.isTime(type)) return "TIME";
  if (DataType.isInterval(type)) return "INTERVAL";
  if (DataType.isBinary(type)) return "BLOB";
  if (DataType.isList(type)) return "LIST";
  if (DataType.isStruct(type)) return "STRUCT";
  if (DataType.isMap(type)) return "MAP";
  return String(type);
}
