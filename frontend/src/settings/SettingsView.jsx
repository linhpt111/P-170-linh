/* Settings: one global page, not one per workspace.
 *
 * Everything here is genuinely account- or deployment-wide — who you are, where
 * the API is, the requirement documents the Agent can read, and the rules you
 * have already confirmed. Anything scoped to a single workspace belongs in that
 * workspace, which is why this page is reachable from the shell rail rather than
 * the workspace navigation.
 */

import React, { useEffect, useMemo, useState } from "react";
import { FileText, Gauge, ShieldCheck, User } from "lucide-react";
import { EmptyState, PageHeader, Panel, SideNav } from "../shared/ui.jsx";

const SECTIONS = [
  { id: "profile", label: "Profile", icon: User },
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
}) {
  const [displayName, setDisplayName] = useState(userWorkspace?.display_name || "Analyst");
  const [role, setRole] = useState(userWorkspace?.role || "data_analyst");
  const [activeSection, setActiveSection] = useState("profile");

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
