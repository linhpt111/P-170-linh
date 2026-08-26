import React, { useEffect, useState } from "react";
import { CheckCircle2, PlugZap } from "lucide-react";
import { PanelTitle } from "../shared/components.jsx";
import { PageHeader } from "../shared/ui.jsx";

export function SettingsView({ apiBase, setApiBase, userWorkspace, updateUserWorkspace, userRules = [] }) {
  const [displayName, setDisplayName] = useState(userWorkspace?.display_name || "Analyst");
  const [role, setRole] = useState(userWorkspace?.role || "data_analyst");
  const [activeSection, setActiveSection] = useState("general");

  useEffect(() => {
    setDisplayName(userWorkspace?.display_name || "Analyst");
    setRole(userWorkspace?.role || "data_analyst");
  }, [userWorkspace]);

  return (
    <section className="settings-page">
      <PageHeader
        eyebrow="Workspace administration"
        title="Settings"
        description="Manage runtime configuration, profiling rules, and connected tools for this workspace."
      />
      <div className="settings-shell">
        <nav className="settings-nav" aria-label="Settings sections">
          <button className={activeSection === "general" ? "active" : ""} type="button" onClick={() => setActiveSection("general")}>General</button>
          <button className={activeSection === "rules" ? "active" : ""} type="button" onClick={() => setActiveSection("rules")}>Profiling rules</button>
          <button className={activeSection === "integrations" ? "active" : ""} type="button" onClick={() => setActiveSection("integrations")}>Integrations</button>
        </nav>
        <div className="settings-content">
          {activeSection === "general" ? (
            <>
              <section className="panel">
                <PanelTitle title="General configuration" aside="Frontend API target" />
                <label>
                  API base URL
                  <input value={apiBase} onChange={(event) => setApiBase(event.target.value)} />
                </label>
                <div className="inline-status status-info">Connection fields are stored locally for this development workspace.</div>
              </section>

              <section className="panel settings-grid-panel">
                <PanelTitle title="User workspace" aside={userWorkspace?.user_id || "browser user"} />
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
                <div className="button-row">
                  <button className="primary-button" type="button" onClick={() => updateUserWorkspace?.({ display_name: displayName, role })}>
                    Save changes
                  </button>
                </div>
              </section>
            </>
          ) : null}

          {activeSection === "integrations" ? (
            <section className="panel settings-tool-panel">
              <PanelTitle title="External tools" aside="MCP connectors" />
              <div className="settings-tool-row">
                <span className="settings-tool-icon"><PlugZap size={18} /></span>
                <div>
                  <strong>Google Stitch MCP</strong>
                  <p>Configured for design reference workflows.</p>
                </div>
                <span className="settings-tool-status"><CheckCircle2 size={15} /> Configured</span>
              </div>
            </section>
          ) : null}

          {activeSection === "rules" ? (
            <section className="panel">
              <PanelTitle title="Confirmed rules" aside={`${userRules.length} rule(s)`} />
              {userRules.length ? (
                <div className="settings-rule-list">
                  {userRules.map((rule) => (
                    <article key={rule.id}>
                      <strong>{rule.rule_type}</strong>
                      <p>{rule.description}</p>
                      <small>{[rule.source_name, rule.column].filter(Boolean).join(" / ") || "Global rule"}</small>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state compact">Confirmed profiling decisions will appear here.</div>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </section>
  );
}
