/* The app's own records — folders, datasets, saved queries, notebooks, query
 * history — kept as JSON documents in a schema of the same DuckDB database,
 * so they persist (and are lost) together with the tables they describe. */

import { checkpoint, database, exec, withDatabase } from "./duckdb.js";

const SCHEMA = "__vdagent";
let ready = null;
let readyFor = null;

/* Once per database: a restarted engine may have fallen back to memory. */
async function ensureSchema() {
  const handle = await database();
  if (readyFor !== handle) {
    readyFor = handle;
    ready = (async () => {
      await exec(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`);
      await exec(
        `CREATE TABLE IF NOT EXISTS ${SCHEMA}.docs (
           kind VARCHAR, id VARCHAR, body VARCHAR, updated_at TIMESTAMP,
           PRIMARY KEY (kind, id))`,
      );
    })().catch((error) => {
      readyFor = null;
      throw error;
    });
  }
  return ready;
}

async function run(sql, ...params) {
  await ensureSchema();
  return withDatabase(async ({ app }) => {
    const statement = await app.prepare(sql);
    try {
      return await statement.query(...params);
    } finally {
      await statement.close();
    }
  });
}

export async function listDocs(kind) {
  const table = await run(`SELECT body FROM ${SCHEMA}.docs WHERE kind = ? ORDER BY updated_at`, kind);
  const column = table.getChildAt(0);
  const docs = [];
  for (let index = 0; index < table.numRows; index += 1) docs.push(JSON.parse(column.get(index)));
  return docs;
}

export async function getDoc(kind, id) {
  const table = await run(`SELECT body FROM ${SCHEMA}.docs WHERE kind = ? AND id = ?`, kind, id);
  return table.numRows ? JSON.parse(table.getChildAt(0).get(0)) : null;
}

export async function putDoc(kind, doc) {
  await run(
    `INSERT OR REPLACE INTO ${SCHEMA}.docs VALUES (?, ?, ?, current_timestamp)`,
    kind,
    doc.id,
    JSON.stringify(doc),
  );
  scheduleCheckpoint();
  return doc;
}

export async function deleteDoc(kind, id) {
  await run(`DELETE FROM ${SCHEMA}.docs WHERE kind = ? AND id = ?`, kind, id);
  scheduleCheckpoint();
}

export async function deleteKind(kind) {
  await run(`DELETE FROM ${SCHEMA}.docs WHERE kind = ?`, kind);
  scheduleCheckpoint();
}

/* Several writes in a row share one checkpoint. */
let pending = null;
export function scheduleCheckpoint() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    checkpoint();
  }, 400);
}

export function newId(prefix) {
  const random = crypto.getRandomValues(new Uint8Array(8));
  return `${prefix}-${Array.from(random, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function now() {
  return new Date().toISOString();
}

export const META_SCHEMA = SCHEMA;
