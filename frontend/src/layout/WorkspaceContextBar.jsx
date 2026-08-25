import React from "react";
import { ArrowLeft, Layers3, Plus } from "lucide-react";
import { navItems } from "../utils/options.js";

const WORKSPACE_VIEWS = [
  ["workspaces", Layers3, "Items"],
  ...navItems,
];

export function WorkspaceContextBar({ workspace, activeView, onNavigate, onBack, onNewItem }) {
  if (!workspace) return null;

  return (
    <section className="workspace-context-bar" aria-label={`${workspace.name} workspace navigation`}>
      <div className="workspace-context-head">
        <button className="workspace-context-back" type="button" onClick={onBack} title="All workspaces" aria-label="All workspaces">
          <ArrowLeft size={16} />
        </button>
        <span className={`workspace-swatch ${workspace.color || "slate"}`}><Layers3 size={16} /></span>
        <div className="workspace-context-copy">
          <span>Workspace</span>
          <strong title={workspace.name}>{workspace.name}</strong>
        </div>
        <button className="primary-button workspace-new-item" type="button" onClick={onNewItem}>
          <Plus size={16} /> New item
        </button>
      </div>
      <nav className="workspace-context-tabs" aria-label="Workspace views">
        {WORKSPACE_VIEWS.map(([id, Icon, label]) => (
          <button
            key={id}
            className={activeView === id ? "active" : ""}
            type="button"
            onClick={() => onNavigate?.(id)}
            aria-current={activeView === id ? "page" : undefined}
          >
            <Icon size={15} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </section>
  );
}
