/* The browser's DuckDB: one database for the whole app.
 *
 * The database file lives in the origin private file system (OPFS), so tables
 * survive a reload and never leave the machine. When OPFS cannot be used (an
 * older browser, or another tab already holds the file) the app falls back to
 * an in-memory database and says so.
 *
 * Two connections share the database: `app` for the app's own reads and
 * writes, `user` for SQL the analyst types, so a BEGIN left open in the
 * editor cannot swallow the app's bookkeeping. */

import * as duckdb from "@duckdb/duckdb-wasm";
import { DataType, util as arrowUtil } from "apache-arrow";
import mvpWasm from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import mvpWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import ehWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import ehWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";

const DATABASE_PATH = "opfs://vdagent.duckdb";
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

let opening = null;

/* The shared database, opened on first use. */
export function database() {
  if (!opening) {
    opening = open().catch((error) => {
      opening = null;
      throw error;
    });
  }
  return opening;
}

async function instantiate() {
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
    eh: { mainModule: ehWasm, mainWorker: ehWorker },
  });
  const worker = new Worker(bundle.mainWorker);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  return { db, worker };
}

async function open() {
  let { db, worker } = await instantiate();
  let persistent = true;
  try {
    await db.open({ path: DATABASE_PATH, accessMode: duckdb.DuckDBAccessMode.READ_WRITE });
  } catch {
    // A failed open can leave the instance half-initialised; start clean.
    persistent = false;
    await db.terminate().catch(() => {});
    worker.terminate();
    ({ db, worker } = await instantiate());
    await db.open({ path: ":memory:" });
  }
  const app = await db.connect();
  const user = await db.connect();
  return { db, app, user, persistent };
}

/* Run SQL on the app connection and return { columns, rows } as plain JSON. */
export async function query(sql, connection = "app") {
  const handle = await database();
  return fromArrow(await handle[connection].query(sql));
}

/* Run SQL for its effect. */
export async function exec(sql, connection = "app") {
  const handle = await database();
  await handle[connection].query(sql);
}

/* The first column of the first row, or null. */
export async function scalar(sql, connection = "app") {
  const { rows } = await query(sql, connection);
  return rows.length ? rows[0][0] : null;
}

/* Flush the write-ahead log into the database file, so a closed tab loses nothing. */
export async function checkpoint() {
  const handle = await database();
  if (!handle.persistent) return;
  try {
    await handle.app.query("CHECKPOINT");
  } catch {
    // A checkpoint can fail while a transaction is open; the next one catches up.
  }
}

/* Make a browser File (read lazily) or bytes visible to SQL under `name`. */
export async function registerFile(name, source) {
  const { db } = await database();
  if (source instanceof Uint8Array) {
    await db.registerFileBuffer(name, source);
  } else {
    await db.registerFileHandle(name, source, duckdb.DuckDBDataProtocol.BROWSER_FILEREADER, true);
  }
}

export async function dropFile(name) {
  const { db } = await database();
  await db.dropFile(name).catch(() => {});
}

/* Bytes of a file DuckDB wrote (COPY ... TO 'name'). */
export async function readFile(name) {
  const { db } = await database();
  return db.copyFileToBuffer(name);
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
