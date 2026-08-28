/* Connections the analyst has already configured.
 *
 * Re-entering a host, port, database, driver and auth mode for every run is the
 * single most repetitive part of database profiling. A saved connection removes
 * all of it. The password is the one field that may not come back: it is stored
 * only when the deployment has an encryption key and the analyst opted in, and
 * otherwise this panel asks for it at the point of use.
 */

import React, { useState } from "react";
import { Database, KeyRound, Plug, ShieldCheck, Trash2 } from "lucide-react";
import { Badge, EmptyState, InlineStatus, Panel } from "../shared/ui.jsx";

export function SavedConnections({
  connections = [],
  canStoreSecrets = false,
  busyId = null,
  onUse,
  onTest,
  onDelete,
}) {
  const [passwords, setPasswords] = useState({});

  if (!connections.length) {
    return (
      <Panel title="Saved connections" className="saved-connections">
        <EmptyState
          icon={Plug}
          size="compact"
          title="No saved connections"
          description="Test a connection below, then save it to reuse it without retyping the details."
        />
      </Panel>
    );
  }

  return (
    <Panel
      title="Saved connections"
      description="Reuse a configured source without re-entering its details."
      aside={`${connections.length} saved`}
      className="saved-connections"
    >
      <div className="connection-list">
        {connections.map((connection) => {
          const needsPassword = !connection.has_secret && connection.auth_type === "username_password";
          const busy = busyId === connection.id;
          return (
            <article className="connection-card" key={connection.id}>
              <header>
                <span className="connection-name">
                  <Database size={15} />
                  <strong>{connection.name}</strong>
                </span>
                <div className="connection-badges">
                  <Badge tone="neutral">{connection.type}</Badge>
                  {connection.has_secret ? (
                    <Badge tone="success" icon={ShieldCheck} title="Password stored encrypted.">saved secret</Badge>
                  ) : (
                    <Badge tone="neutral" icon={KeyRound} title="Password is asked for on each use.">no secret</Badge>
                  )}
                  {connection.last_test_status ? (
                    <Badge tone={connection.last_test_status === "ok" ? "success" : "critical"}>
                      {connection.last_test_status === "ok" ? "tested ok" : "last test failed"}
                    </Badge>
                  ) : null}
                </div>
              </header>

              <p className="connection-target">
                {connection.username ? `${connection.username}@` : ""}
                {connection.host}:{connection.port}
                {connection.database ? ` / ${connection.database}` : ""}
              </p>

              {needsPassword ? (
                <label className="connection-password">
                  Password
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={passwords[connection.id] || ""}
                    placeholder="Required for this connection"
                    onChange={(event) =>
                      setPasswords((current) => ({ ...current, [connection.id]: event.target.value }))
                    }
                  />
                </label>
              ) : null}

              <div className="button-row">
                <button
                  className="primary-button"
                  type="button"
                  disabled={busy || (needsPassword && !passwords[connection.id])}
                  onClick={() => onUse?.(connection, passwords[connection.id])}
                >
                  {busy ? "Connecting..." : "Connect and list tables"}
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  disabled={busy || (needsPassword && !passwords[connection.id])}
                  onClick={() => onTest?.(connection, passwords[connection.id])}
                >
                  Test
                </button>
                <button
                  className="icon-button"
                  type="button"
                  onClick={() => onDelete?.(connection)}
                  aria-label={`Delete ${connection.name}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {!canStoreSecrets ? (
        <InlineStatus tone="info">
          This deployment has no credential encryption key configured, so passwords are never stored.
          Set <code>CONNECTION_SECRET_KEY</code> to enable saving them.
        </InlineStatus>
      ) : null}
    </Panel>
  );
}
