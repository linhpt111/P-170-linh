/* Settings: one global page, not one per workspace.
 *
 * Everything here is genuinely account- or deployment-wide — who you are, where
 * the API is, the requirement documents the Agent can read, and the rules you
 * have already confirmed. Anything scoped to a single workspace belongs in that
 * workspace, which is why this page is reachable from the shell rail rather than
 * the workspace navigation.
 */

import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, CircleAlert, FileText, Gauge, Palette, ShieldCheck, Sparkles, User } from "lucide-react";
import { EmptyState, PageHeader, Panel, SideNav } from "../shared/ui.jsx";
import { fetchAssistantStatus } from "../services/dataApi.js";
import { ACCENTS } from "../workbench/usePreferences.js";

const SECTIONS = [
  { id: "profile", label: "Profile", icon: User },
  { id: "ai", label: "AI assistant", icon: Sparkles },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "documents", label: "Requirement documents", icon: FileText },
  { id: "rules", label: "Confirmed rules", icon: ShieldCheck },
  { id: "runtime", label: "Runtime", icon: Gauge },
];

export function SettingsView({
  apiBase,
  setApiBase,
  userWorkspace,
  updateUserWorkspace,
  userRules = [],
  knowledgeDocs = [],
  preferences,
  onUpdatePreferences,
  onUpdateAi,
  initialSection = "profile",
}) {
  const [displayName, setDisplayName] = useState(userWorkspace?.display_name || "Analyst");
  const [role, setRole] = useState(userWorkspace?.role || "data_analyst");
  const [activeSection, setActiveSection] = useState(initialSection);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    setDisplayName(userWorkspace?.display_name || "Analyst");
    setRole(userWorkspace?.role || "data_analyst");
  }, [userWorkspace]);

  const navItems = useMemo(
    () =>
      SECTIONS.map((section) => ({
        ...section,
        count:
          section.id === "documents"
            ? knowledgeDocs.length
            : section.id === "rules"
              ? userRules.length
              : undefined,
      })),
    [knowledgeDocs.length, userRules.length],
  );

  const dirty =
    displayName !== (userWorkspace?.display_name || "Analyst") || role !== (userWorkspace?.role || "data_analyst");

  return (
    <section className="settings-page">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Applies to every workspace. Workspace-specific choices live inside each workspace."
      />
      <div className="settings-shell">
        <SideNav
          items={navItems}
          activeId={activeSection}
          onSelect={setActiveSection}
          ariaLabel="Settings sections"
        />

        <div className="settings-content">
          {activeSection === "profile" ? (
            <Panel title="Your profile" description="How you are identified on reports, comments and review decisions.">
              <div className="form-grid">
                <label>
                  Display name
                  <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
                </label>
                <label>
                  Role
                  <select value={role} onChange={(event) => setRole(event.target.value)}>
                    <option value="data_analyst">Data Analyst</option>
                    <option value="data_steward">Data Steward</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
              </div>
              <div className="step-actions">
                <button
                  className="primary-button"
                  type="button"
                  disabled={!dirty}
                  onClick={() => updateUserWorkspace?.({ display_name: displayName, role })}
                >
                  Save changes
                </button>
                {userWorkspace?.user_id ? (
                  <small className="helper-text">Signed in as {userWorkspace.user_id}.</small>
                ) : null}
              </div>
            </Panel>
          ) : null}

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

          {activeSection === "documents" ? (
            <Panel
              title="Requirement documents"
              description="PDF, Word and text files the Agent reads when it configures a profiling run."
              aside={`${knowledgeDocs.length} document(s)`}
            >
              {knowledgeDocs.length ? (
                <div className="settings-rule-list">
                  {knowledgeDocs.map((document) => (
                    <article key={document.id}>
                      <strong>{document.name}</strong>
                      <p>{document.summary || "No summary was extracted."}</p>
                      <small>
                        {document.status === "ingested" ? "Text extracted" : "Metadata only"} ·{" "}
                        {Math.max(1, Math.round((document.size || 0) / 1024))} KB
                      </small>
                    </article>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={FileText}
                  size="compact"
                  title="No documents uploaded"
                  description="Upload one from the Agent bar in the profiling flow, and it becomes available to every workspace."
                />
              )}
            </Panel>
          ) : null}

          {activeSection === "rules" ? (
            <Panel
              title="Confirmed rules"
              description="Decisions you approved in a plan, kept as reusable context for the Agent."
              aside={`${userRules.length} rule(s)`}
            >
              {userRules.length ? (
                <div className="settings-rule-list">
                  {userRules.map((rule) => (
                    <article key={rule.id}>
                      <strong>{rule.rule_type.replace(/_/g, " ")}</strong>
                      <p>{rule.description}</p>
                      <small>{[rule.source_name, rule.column].filter(Boolean).join(" / ") || "Applies to every source"}</small>
                    </article>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={ShieldCheck}
                  size="compact"
                  title="Nothing confirmed yet"
                  description="Confirming a profiling plan records its decisions here."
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
