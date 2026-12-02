/* Calls to the data workspace API (/data/...): tables, SQL, notebooks, assistant.
 *
 * Every function takes the API base first, like the rest of services/api.js, so
 * the Settings page can point the whole app at another backend at once. */

import { postJson, requestJson } from "./api.js";

const qs = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ""),
  ).toString();

export function fetchDataTree(apiBase, { userId, workspaceId }) {
  return requestJson(`${apiBase}/data/tree?${qs({ user_id: userId, workspace_id: workspaceId })}`);
}

export function importFiles(apiBase, { files, userId, workspaceId, folderId }) {
  const form = new FormData();
  Array.from(files).forEach((file) => form.append("files", file, file.name));
  form.append("user_id", userId);
  form.append("workspace_id", workspaceId);
  if (folderId) form.append("folder_id", folderId);
  return requestJson(`${apiBase}/data/import/files`, { method: "POST", body: form });
}

export function importRemote(apiBase, body) {
  return postJson(`${apiBase}/data/import/remote`, body);
}

export function importDatabase(apiBase, body) {
  return postJson(`${apiBase}/data/import/database`, body);
}

export function listSamples(apiBase) {
  return requestJson(`${apiBase}/data/samples`);
}

export function importSample(apiBase, body) {
  return postJson(`${apiBase}/data/import/sample`, body);
}

export function updateDataset(apiBase, datasetId, body) {
  return requestJson(`${apiBase}/data/datasets/${datasetId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function deleteDataset(apiBase, datasetId, userId) {
  return requestJson(`${apiBase}/data/datasets/${datasetId}?${qs({ user_id: userId })}`, { method: "DELETE" });
}

export function fetchRows(apiBase, datasetId, { userId, offset, limit, sort, direction, search }, signal) {
  return requestJson(
    `${apiBase}/data/datasets/${datasetId}/rows?${qs({ user_id: userId, offset, limit, sort, direction, search })}`,
    { signal },
  );
}

export function fetchColumnStats(apiBase, datasetId, userId, signal) {
  return requestJson(`${apiBase}/data/datasets/${datasetId}/column-stats?${qs({ user_id: userId })}`, { signal });
}

export function inspectDataset(apiBase, datasetId, userId, signal) {
  return requestJson(`${apiBase}/data/datasets/${datasetId}/inspect?${qs({ user_id: userId })}`, { signal });
}

export function datasetExportUrl(apiBase, datasetId, { userId, format = "csv", limit }) {
  return `${apiBase}/data/datasets/${datasetId}/export?${qs({ user_id: userId, format, limit })}`;
}

/* A table as a File, so screens built around uploads (profiling, tests) can take
 * a workspace table without the analyst downloading and re-uploading it. */
export async function datasetAsFile(apiBase, dataset, { userId, limit } = {}) {
  const response = await fetch(datasetExportUrl(apiBase, dataset.id, { userId, format: "csv", limit }));
  if (!response.ok) throw new Error(`Could not read ${dataset.name} (${response.status})`);
  const blob = await response.blob();
  const base = (dataset.name || dataset.table_name).replace(/\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx)$/i, "");
  return new File([blob], `${base}.csv`, { type: "text/csv" });
}

export function runQuery(apiBase, body, signal) {
  return requestJson(`${apiBase}/data/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export function saveQueryAsTable(apiBase, body) {
  return postJson(`${apiBase}/data/query/save-table`, body);
}

export async function downloadQueryResult(apiBase, body) {
  const response = await fetch(`${apiBase}/data/query/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.detail || `Export failed (${response.status})`);
  }
  saveBlob(await response.blob(), `query_result.${body.format || "csv"}`);
}

export function fetchQueryHistory(apiBase, { userId, workspaceId }) {
  return requestJson(`${apiBase}/data/query/history?${qs({ user_id: userId, workspace_id: workspaceId })}`);
}

export function clearQueryHistory(apiBase, { userId, workspaceId }) {
  return requestJson(`${apiBase}/data/query/history?${qs({ user_id: userId, workspace_id: workspaceId })}`, {
    method: "DELETE",
  });
}

export function saveQuery(apiBase, { id, ...body }) {
  return id
    ? requestJson(`${apiBase}/data/saved-queries/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
    : postJson(`${apiBase}/data/saved-queries`, body);
}

export function deleteSavedQuery(apiBase, queryId, userId) {
  return requestJson(`${apiBase}/data/saved-queries/${queryId}?${qs({ user_id: userId })}`, { method: "DELETE" });
}

export function fetchNotebook(apiBase, notebookId, userId) {
  return requestJson(`${apiBase}/data/notebooks/${notebookId}?${qs({ user_id: userId })}`);
}

export function saveNotebook(apiBase, { id, ...body }) {
  return id
    ? requestJson(`${apiBase}/data/notebooks/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
    : postJson(`${apiBase}/data/notebooks`, body);
}

export function deleteNotebook(apiBase, notebookId, userId) {
  return requestJson(`${apiBase}/data/notebooks/${notebookId}?${qs({ user_id: userId })}`, { method: "DELETE" });
}

export function fetchAssistantStatus(apiBase) {
  return requestJson(`${apiBase}/data/assistant/status`);
}

export function askDataAssistant(apiBase, body, signal) {
  return requestJson(`${apiBase}/data/assistant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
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
