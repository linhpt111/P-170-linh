export const DEFAULT_API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1";

export async function requestJson(url, options = {}) {
  let response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    // A cancelled request is not a failure; callers recognise it by name.
    if (error?.name === "AbortError" || options.signal?.aborted) throw error;
    throw new Error(`${error?.message || "Network request failed"} (${url})`);
  }
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!response.ok) {
    const message = data?.detail || data?.message || `Request failed with ${response.status}`;
    throw new Error(typeof message === "string" ? message : JSON.stringify(message));
  }
  return data;
}

export function postJson(url, body) {
  return requestJson(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function fileForm(files, fieldName = "file") {
  const form = new FormData();
  if (Array.isArray(files)) {
    files.forEach((file) => form.append(fieldName, file));
  } else if (files) {
    form.append(fieldName, files);
  }
  return form;
}

export function databaseConnectionFromForm(values) {
  return {
    type: values.type,
    host: values.host,
    database: values.database || "",
    username: values.username || null,
    password: values.password || null,
    port: Number(values.port || (values.type === "postgresql" ? 5432 : 1433)),
    driver: values.driver || null,
    auth_type: values.authType,
    access_token: values.accessToken || null,
    aws_region: values.awsRegion || null,
    ssl_mode: values.sslMode || null,
    encrypt: true,
    trust_server_certificate: false,
  };
}

/* ---- Profiling configuration -------------------------------------------
 * The catalog is the backend's own list of metric groups, rules, sections,
 * masking strategies and tests. The config screens read it rather than
 * carrying a second copy that can drift.
 */

export function fetchProfilingCatalog(apiBase) {
  return requestJson(`${apiBase}/profiling/catalog`);
}

export function fetchMaskingStrategies(apiBase) {
  return requestJson(`${apiBase}/pii/strategies`);
}

/* ---- PII ---------------------------------------------------------------- */

export function detectFilePii(apiBase, file) {
  return requestJson(`${apiBase}/pii/detect/file`, { method: "POST", body: fileForm(file, "file") });
}

export function detectDatabasePii(apiBase, { connection, schemaName, tableName, limit = 100 }) {
  return postJson(`${apiBase}/pii/detect/database`, {
    connection,
    schema_name: schemaName || null,
    table_name: tableName,
    limit,
  });
}

export function previewMasking(apiBase, { policies, rows }) {
  return postJson(`${apiBase}/pii/preview`, { policies, rows });
}

/* ---- Statistical test eligibility --------------------------------------- */

export function testEligibilityForFile(apiBase, file) {
  return requestJson(`${apiBase}/analysis/test-eligibility/file`, {
    method: "POST",
    body: fileForm(file, "file"),
  });
}

export function testEligibilityForDatabase(apiBase, { connection, schemaName, tableName }) {
  return postJson(`${apiBase}/analysis/test-eligibility/database`, {
    connection,
    schema_name: schemaName || null,
    table_name: tableName,
  });
}

export function testEligibilityForColumns(apiBase, { sourceName, columns, distinctCounts }) {
  return postJson(`${apiBase}/analysis/test-eligibility/columns`, {
    source_name: sourceName || "",
    columns: columns || [],
    distinct_counts: distinctCounts || {},
  });
}

/* ---- Unified profiling run ---------------------------------------------- */

export function runFileProfiling(apiBase, { files, config, targets, userId, workspaceId }) {
  const form = fileForm(Array.from(files || []), "files");
  form.append("config", JSON.stringify(config || {}));
  if (targets?.length) form.append("targets", JSON.stringify(targets));
  form.append("user_id", userId);
  form.append("workspace_id", workspaceId);
  return requestJson(`${apiBase}/profile/run/files`, { method: "POST", body: form });
}

export function runDatabaseProfiling(apiBase, body) {
  return postJson(`${apiBase}/profile/run/database`, body);
}

/* ---- Saved connections --------------------------------------------------- */

export function listConnections(apiBase, userId) {
  return requestJson(`${apiBase}/connections?user_id=${encodeURIComponent(userId)}`);
}

export function connectionCapabilities(apiBase) {
  return requestJson(`${apiBase}/connections/capabilities`);
}

export function saveConnection(apiBase, { name, connectorId, connection, savePassword, userId }) {
  return postJson(`${apiBase}/connections`, {
    name,
    connector_id: connectorId || "",
    connection,
    save_password: Boolean(savePassword),
    user_id: userId,
  });
}

export function testSavedConnection(apiBase, connectionId, { userId, password }) {
  return postJson(
    `${apiBase}/connections/${connectionId}/test?user_id=${encodeURIComponent(userId)}`,
    { password: password || null },
  );
}

export function listSavedConnectionTables(apiBase, connectionId, { userId, password }) {
  return postJson(
    `${apiBase}/connections/${connectionId}/tables?user_id=${encodeURIComponent(userId)}`,
    { password: password || null },
  );
}

export function deleteConnection(apiBase, connectionId, userId) {
  return requestJson(
    `${apiBase}/connections/${connectionId}?user_id=${encodeURIComponent(userId)}`,
    { method: "DELETE" },
  );
}

/* ---- Agent-authored configuration ---------------------------------------- */

export function draftProfilingConfig(apiBase, body) {
  return postJson(`${apiBase}/agent/profiling-config`, body);
}

export function draftProfilingConfigFromFile(apiBase, { file, instruction, userId, documentIds, currentConfig }) {
  const form = fileForm(file, "file");
  form.append("instruction", instruction || "");
  form.append("user_id", userId);
  if (documentIds?.length) form.append("document_ids", documentIds.join(","));
  if (currentConfig) form.append("current_config", JSON.stringify(currentConfig));
  return requestJson(`${apiBase}/agent/profiling-config/from-file`, { method: "POST", body: form });
}

export function suggestRulesForReport(apiBase, { runId, userId }) {
  return requestJson(
    `${apiBase}/profiling/rules/suggest?run_id=${encodeURIComponent(runId)}&user_id=${encodeURIComponent(userId)}`,
  );
}
