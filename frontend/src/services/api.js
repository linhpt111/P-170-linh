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

/* ---- Folders of the file tree --------------------------------------------- */

export function listFolders(apiBase) {
  return requestJson(`${apiBase}/folders`);
}

export function createFolder(apiBase, name) {
  return postJson(`${apiBase}/folders`, { name });
}

export function renameFolder(apiBase, folderId, name) {
  return requestJson(`${apiBase}/folders/${folderId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export function deleteFolder(apiBase, folderId) {
  return requestJson(`${apiBase}/folders/${folderId}`, { method: "DELETE" });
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
