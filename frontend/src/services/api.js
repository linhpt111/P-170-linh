import * as workspace from "../engine/workspace.js";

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
  let isJson = true;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      isJson = false;
      data = { message: text };
    }
  }
  // An address without "https://", or one typed halfway, lands on the app's own page, which
  // answers 200 with HTML. Passing that on would hand callers an object where they expect a list.
  if (response.ok && !isJson) {
    throw new Error(`The server did not answer with JSON (${url}). Check the API address in Settings → Runtime.`);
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

/* The databases the bridge server can read, with their default ports and the
 * quote character for names (PostgreSQL "x", MySQL and MariaDB `x`). */
export const DATABASE_TYPES = {
  postgresql: { label: "PostgreSQL", port: 5432, quote: '"' },
  mysql: { label: "MySQL", port: 3306, quote: "`" },
  mariadb: { label: "MariaDB", port: 3306, quote: "`" },
};

export function databaseLabel(type) {
  return DATABASE_TYPES[type]?.label || type;
}

/* A name quoted the way the source database expects. */
export function quoteForDatabase(type, name) {
  const quote = DATABASE_TYPES[type]?.quote || '"';
  return `${quote}${String(name).split(quote).join(quote + quote)}${quote}`;
}

export function databaseConnectionFromForm(values) {
  return {
    type: values.type,
    host: values.host,
    database: values.database || "",
    username: values.username || null,
    password: values.password || null,
    port: Number(values.port || DATABASE_TYPES[values.type]?.port || 5432),
    driver: values.driver || null,
    auth_type: values.authType,
    access_token: values.accessToken || null,
    aws_region: values.awsRegion || null,
    ssl_mode: values.sslMode || null,
    encrypt: true,
    trust_server_certificate: false,
  };
}

/* ---- Folders of the file tree (kept in the browser with the tables) -------- */

export function listFolders() {
  return workspace.listFolders();
}

export function createFolder(apiBase, name) {
  return workspace.createFolder(name);
}

export function renameFolder(apiBase, folderId, name) {
  return workspace.renameFolder(folderId, name);
}

export function deleteFolder(apiBase, folderId) {
  return workspace.deleteFolder(folderId);
}

/* ---- Saved connections --------------------------------------------------- */

export function listConnections(apiBase, userId) {
  return requestJson(`${apiBase}/connections?user_id=${encodeURIComponent(userId)}`);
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

/* Run a read-only query directly on a saved PostgreSQL connection. */
export function queryConnection(apiBase, connectionId, { userId, password, sql, limit }) {
  return postJson(`${apiBase}/connections/${connectionId}/query?user_id=${encodeURIComponent(userId)}`, {
    password: password || null,
    sql,
    limit,
  });
}

/* Tables and columns of a saved PostgreSQL connection. */
export function connectionSchema(apiBase, connectionId, { userId, password }) {
  return postJson(`${apiBase}/connections/${connectionId}/schema?user_id=${encodeURIComponent(userId)}`, { password: password || null });
}
