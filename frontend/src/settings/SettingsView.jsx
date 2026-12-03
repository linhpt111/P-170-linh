/* Settings: the assistant's model, how the workbench looks, saved database
 * connections and where the browser sends its requests. Everything except the
 * connections stays in this browser. */

import React, { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Database, Gauge, Palette, Sparkles, Trash2 } from "lucide-react";
import { EmptyState, PageHeader, Panel, SideNav } from "../shared/ui.jsx";
import { deleteConnection } from "../services/api.js";
import { fetchAssistantStatus } from "../services/dataApi.js";
import { ACCENTS } from "../workbench/usePreferences.js";

const SECTIONS = [
  { id: "ai", label: "AI assistant", icon: Sparkles },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "connections", label: "Connections", icon: Database },
  { id: "runtime", label: "Runtime", icon: Gauge },
];

export function SettingsView({
  apiBase,
  setApiBase,
  userId,
  connections = [],
  onConnectionsChanged,
  preferences,
  onUpdatePreferences,
  onUpdateAi,
  showToast,
  initialSection = "ai",
}) {
  const [activeSection, setActiveSection] = useState(initialSection);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  const navItems = SECTIONS.map((section) => ({
    ...section,
    count: section.id === "connections" ? connections.length : undefined,
  }));

  async function removeConnection(connection) {
    try {
      await deleteConnection(apiBase, connection.id, userId);
      await onConnectionsChanged?.();
      showToast?.(`Removed "${connection.name}"`, "success");
    } catch (problem) {
      showToast?.(problem.message, "critical");
    }
  }

  return (
    <section className="settings-page">
      <PageHeader eyebrow="Workbench" title="Settings" description="Preferences for this browser and the connections saved on the server." />
      <div className="settings-shell">
        <SideNav items={navItems} activeId={activeSection} onSelect={setActiveSection} ariaLabel="Settings sections" />

        <div className="settings-content">
          {activeSection === "ai" && preferences ? (
            <AiSettings apiBase={apiBase} ai={preferences.ai} onUpdateAi={onUpdateAi} />
          ) : null}

          {activeSection === "appearance" && preferences ? (
            <Panel title="Appearance" description="How the workspace looks in this browser.">
              <div className="wb-setting-row">
                <span>Theme</span>
                <div className="wb-segmented">
                  {["system", "light", "dark"].map((theme) => (
                    <button key={theme} type="button" className={preferences.theme === theme ? "active" : ""} onClick={() => onUpdatePreferences({ theme })}>
                      {theme[0].toUpperCase() + theme.slice(1)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="wb-setting-row">
                <span>Accent colour</span>
                <div className="wb-swatches">
                  {Object.entries(ACCENTS).map(([id, accent]) => (
                    <button
                      key={id}
                      type="button"
                      className={`wb-swatch ${preferences.accent === id ? "active" : ""}`}
                      style={{ background: accent.value }}
                      onClick={() => onUpdatePreferences({ accent: id })}
                      aria-label={accent.label}
                      title={accent.label}
                    />
                  ))}
                </div>
              </div>
              <div className="wb-setting-row">
                <span>Rows per preview page</span>
                <select value={preferences.previewPageSize} onChange={(event) => onUpdatePreferences({ previewPageSize: Number(event.target.value) })}>
                  {[100, 500, 1000, 5000].map((size) => <option key={size} value={size}>{size.toLocaleString()}</option>)}
                </select>
              </div>
            </Panel>
          ) : null}

          {activeSection === "connections" ? (
            <Panel
              title="Database connections"
              description="Saved from the import dialog and listed under Remote Sources. Removing one keeps the tables already imported from it."
              aside={`${connections.length} saved`}
            >
              {connections.length ? (
                <div className="settings-rule-list">
                  {connections.map((connection) => (
                    <article key={connection.id} className="wb-connection-row">
                      <div>
                        <strong>{connection.name}</strong>
                        <p>{connection.type} · {connection.host}{connection.port ? `:${connection.port}` : ""}/{connection.database}</p>
                        <small>
                          {connection.has_secret ? "Password saved, encrypted" : "Asks for the password on use"}
                          {connection.last_test_status ? ` · last test: ${connection.last_test_status}` : ""}
                        </small>
                      </div>
                      <button type="button" className="secondary-button danger" onClick={() => removeConnection(connection)}>
                        <Trash2 size={14} /> Remove
                      </button>
                    </article>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={Database}
                  size="compact"
                  title="No saved connections"
                  description="Connect a PostgreSQL or SQL Server database from Import → Database; it is tested before it is saved."
                />
              )}
            </Panel>
          ) : null}

          {activeSection === "runtime" ? (
            <Panel title="Runtime" description="Where this browser sends its requests.">
              <label>
                API base URL
                <input value={apiBase} onChange={(event) => setApiBase(event.target.value)} />
              </label>
              <p className="helper-text">
                Kept in this browser only. Source-database credentials are never stored here — they are
                saved as connections on the server, encrypted, and only when you ask for it.
              </p>
            </Panel>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/* Which model the data assistant uses from this browser. A key typed here is
 * the analyst's own: it stays in this browser and is sent only with their
 * assistant requests, never stored on the server. */
function AiSettings({ apiBase, ai, onUpdateAi }) {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    fetchAssistantStatus(apiBase).then(setStatus).catch(() => setStatus(null));
  }, [apiBase]);
  const providers = status?.providers || [];
  const current = providers.find((item) => item.id === ai.provider);
  return (
    <Panel title="AI assistant" description="The model that writes SQL for your questions in the Assistant panel.">
      <div className="wb-ai-status">
        {status?.configured ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
        <span>
          {status
            ? status.configured
              ? <>The server provides <b>{status.provider}</b> · {status.model}.</>
              : <>No server key is configured. Add your own key below, or the assistant uses its built-in analyses.</>
            : "Could not reach the assistant service."}
        </span>
      </div>
      <div className="form-grid">
        <label>
          Provider
          <select value={ai.provider} onChange={(event) => onUpdateAi({ provider: event.target.value, model: "" })}>
            <option value="default">Server default</option>
            {providers.map((provider) => (
              <option key={provider.id} value={provider.id} disabled={!provider.allowed}>
                {provider.label}{provider.allowed ? "" : " (disabled on this server)"}
              </option>
            ))}
          </select>
        </label>
        {ai.provider !== "default" ? (
          <label>
            Model
            <input
              list="wb-model-options"
              value={ai.model}
              placeholder={current?.default_model || "model name"}
              onChange={(event) => onUpdateAi({ model: event.target.value })}
            />
            <datalist id="wb-model-options">
              {(current?.models || []).map((model) => <option key={model} value={model} />)}
            </datalist>
          </label>
        ) : null}
        {ai.provider !== "default" && ai.provider !== "ollama" ? (
          <label>
            API key {current?.configured ? <small>(optional — the server has one)</small> : null}
            <input type="password" value={ai.apiKey} autoComplete="off" onChange={(event) => onUpdateAi({ apiKey: event.target.value })} placeholder="sk-…" />
          </label>
        ) : null}
        {ai.provider === "custom" ? (
          <label>
            Base URL
            <input value={ai.baseUrl} onChange={(event) => onUpdateAi({ baseUrl: event.target.value })} placeholder="https://host/v1" />
          </label>
        ) : null}
      </div>
      <label className="wb-check">
        <input type="checkbox" checked={ai.explainResults !== false} onChange={(event) => onUpdateAi({ explainResults: event.target.checked })} />
        Explain results in words after the queries run (one more model call)
      </label>
      <p className="helper-text">
        Keys typed here stay in this browser and are sent only with your own assistant requests. The assistant only ever
        runs read-only SQL, and sees table schemas and a few example values, not whole tables.
      </p>
    </Panel>
  );
}
