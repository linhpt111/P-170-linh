/* The data workspace as the views see it: tables, SQL, notebooks, exports.
 *
 * Everything here runs in the browser on DuckDB-WASM (see ../engine). The
 * backend is only reached to fetch remote files and to read from a saved
 * PostgreSQL connection, so the server never holds the analyst's tables.
 *
 * Functions keep the API base as their first argument so callers did not have
 * to change; the local ones ignore it. */

import * as workspace from "../engine/workspace.js";
import { isPersistent } from "../engine/duckdb.js";

export { database as startEngine, engineStatus, onEngineStatus } from "../engine/duckdb.js";
import { requestJson } from "./api.js";

export function fetchDataTree() {
  return workspace.tree();
}

/* False when tables live only in memory: another tab holds the browser's
 * database file, or this browser cannot store files for the site. */
export function storageIsPersistent() {
  return isPersistent();
}

export function importFiles(apiBase, { files, folderId }) {
  return workspace.importFiles(files, folderId);
}

/* Remote files are fetched by the backend (no CORS limits, size checks, no
 * private addresses) and loaded here. */
export async function importRemote(apiBase, body) {
  const { blob, fileName, label, meta } = await fetchFile(`${apiBase}/remote/fetch`, body);
  return workspace.importSource({
    source: blob,
    fileName,
    folderId: body.folder_id,
    sourceType: body.provider,
    sourceLabel: label,
    sourceMeta: meta,
  });
}

export async function importDatabase(apiBase, { connection_id: connectionId, folder_id: folderId, user_id: userId, workspace_id: _workspace, name, ...body }) {
  // The connection belongs to a user; the server looks it up by the user_id query parameter.
  const owner = encodeURIComponent(userId || "anonymous");
  const url = `${apiBase}/connections/${encodeURIComponent(connectionId)}/extract?user_id=${owner}`;
  const { blob, fileName, label, meta } = await fetchFile(url, { ...body, name });
  const [dataset] = await workspace.importSource({
    source: blob,
    fileName,
    folderId,
    sourceType: "database",
    sourceLabel: label,
    sourceMeta: meta,
  });
  if (dataset.name.endsWith(".csv")) return workspace.updateDataset(dataset.id, { name: dataset.name.slice(0, -4) });
  return dataset;
}

/* The folder with this name (letter case aside), made if there is none yet. */
export async function folderNamed(name) {
  const found = (await workspace.listFolders()).find((folder) => folder.name.toLowerCase() === name.toLowerCase());
  return found ? found.id : (await workspace.createFolder(name)).id;
}

/* A MotherDuck table, read with the analyst's own token straight from the browser. */
export async function importMotherDuck({ token, database, schema, table, limit, folderId }) {
  const { motherDuckTableCsv } = await import("../engine/motherduck.js");
  const csv = await motherDuckTableCsv(token, { database, schema, table, limit });
  return workspace.importSource({
    source: new File([csv], `${table}.csv`, { type: "text/csv" }),
    fileName: `${table}.csv`,
    folderId,
    sourceType: "motherduck",
    sourceLabel: `MotherDuck · ${database}.${schema}.${table}`,
    sourceMeta: { database, schema, table, row_limit: limit },
  });
}

async function fetchFile(url, body) {
  let response;
  try {
    response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch (error) {
    throw new Error(`${error?.message || "Network request failed"}. Is the VDAgent server running?`);
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail || `Download failed (${response.status})`);
  }
  const header = (name) => decodeURIComponent(response.headers.get(name) || "");
  let meta = {};
  try {
    meta = JSON.parse(header("X-Source-Meta") || "{}");
  } catch {
    meta = {};
  }
  return { blob: await response.blob(), fileName: header("X-File-Name") || "download.csv", label: header("X-Source-Label"), meta };
}

export function listSamples() {
  return workspace.listSamples();
}

export async function importSample(apiBase, { sample_id: sampleId, folder_id: folderId }) {
  return workspace.importSample(sampleId, folderId);
}

export function updateDataset(apiBase, datasetId, body) {
  return workspace.updateDataset(datasetId, body);
}

export function deleteDataset(apiBase, datasetId) {
  return workspace.deleteDataset(datasetId);
}

export function fetchRows(apiBase, datasetId, options) {
  return workspace.rows(datasetId, options);
}

export function fetchColumnStats(apiBase, datasetId) {
  return workspace.columnStats(datasetId);
}

export function inspectDataset(apiBase, datasetId) {
  return workspace.inspectDataset(datasetId);
}

export async function downloadDataset(datasetId, format = "csv") {
  const { blob, filename } = await workspace.exportDataset(datasetId, format);
  saveBlob(blob, filename);
}

export function runQuery(apiBase, body) {
  return workspace.runQuery(body);
}

export function saveQueryAsTable(apiBase, body) {
  return workspace.saveQueryAsTable(body);
}

export async function downloadQueryResult(apiBase, { sql, format = "csv" }) {
  saveBlob(await workspace.exportQuery(sql, format), `query_result.${format}`);
}

export function fetchQueryHistory() {
  return workspace.queryHistory();
}

export function clearQueryHistory() {
  return workspace.clearHistory();
}

export function saveQuery(apiBase, body) {
  return workspace.saveQuery(body);
}

export function deleteSavedQuery(apiBase, queryId) {
  return workspace.deleteSavedQuery(queryId);
}

export function fetchNotebook(apiBase, notebookId) {
  return workspace.fetchNotebook(notebookId);
}

export function saveNotebook(apiBase, body) {
  return workspace.saveNotebook(body);
}

export function deleteNotebook(apiBase, notebookId) {
  return workspace.deleteNotebook(notebookId);
}

/* Which AI providers the server can proxy, and whether it holds a key for each. */
export function fetchAssistantStatus(apiBase) {
  return requestJson(`${apiBase}/ai/providers`);
}

export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function rowsToCsv(columns, rows) {
  const escape = (value) => {
    if (value === null || value === undefined) return "";
    const text = typeof value === "object" ? JSON.stringify(value) : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.map((column) => escape(column.name)).join(","), ...rows.map((row) => row.map(escape).join(","))].join("\n");
}
