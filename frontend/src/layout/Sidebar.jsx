import React from "react";
import {
  BarChart3,
  CheckCircle2,
  Layers3,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
} from "lucide-react";

export function Sidebar({
  activeView,
  setActiveView,
  loading,
  collapsed,
  setCollapsed,
  onResizeStart,
  workspaces = [],
  activeWorkspaceId,
  openWorkspaceId,
  onOpenWorkspace,
  onOpenAllWorkspaces,
}) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">FD</div>
        <div className="brand-copy">
          <strong>Fabric Data</strong>
          <span>Intelligence Surface</span>
        </div>
        <button
          className="sidebar-collapse-button"
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>
      <nav className="nav-list" aria-label="Primary navigation">
        <button
          className={`nav-item ${activeView === "dashboard" ? "active" : ""}`}
          type="button"
          onClick={() => setActiveView("dashboard")}
          title={collapsed ? "Overview Dashboard" : undefined}
        >
          <BarChart3 size={18} />
          <span>Overview Dashboard</span>
        </button>
      </nav>

      <section className="sidebar-workspaces" aria-label="Workspaces">
        <div className="sidebar-section-head">
          <span>Workspaces</span>
          <button type="button" onClick={onOpenAllWorkspaces} title="All workspaces" aria-label="All workspaces">
            <Layers3 size={14} />
          </button>
        </div>
        <div className="sidebar-workspace-list">
          {workspaces.length ? workspaces.map((workspace) => (
            <button
              key={workspace.id}
              className={`sidebar-workspace ${workspace.id === openWorkspaceId ? "active" : ""}`}
              type="button"
              onClick={() => onOpenWorkspace?.(workspace.id)}
              title={collapsed ? workspace.name : undefined}
            >
              <span className={`sidebar-workspace-dot ${workspace.color || "slate"}`} />
              <span className="sidebar-workspace-name">{workspace.name}</span>
              <b>{workspace.report_count || 0}</b>
            </button>
          )) : <p className="sidebar-workspace-empty">No workspaces</p>}
        </div>
        <button
          className={`nav-item sidebar-all-workspaces ${activeView === "workspaces" && !openWorkspaceId ? "active" : ""}`}
          type="button"
          onClick={onOpenAllWorkspaces}
          title={collapsed ? "All workspaces" : undefined}
        >
          <Layers3 size={17} />
          <span>All workspaces</span>
        </button>
      </section>
      <nav className="nav-list sidebar-global-nav" aria-label="Account">
        <button
          className={`nav-item ${activeView === "settings" ? "active" : ""}`}
          type="button"
          onClick={() => setActiveView("settings")}
          title={collapsed ? "Settings" : undefined}
        >
          <Settings size={18} />
          <span>Settings</span>
        </button>
      </nav>
      <div className="sidebar-status">
        {loading ? <Loader2 className="spin" size={16} /> : <CheckCircle2 size={16} />}
        <span>{loading || "Ready"}</span>
      </div>
      <button
        className="sidebar-resize-handle"
        type="button"
        onMouseDown={onResizeStart}
        aria-label="Resize sidebar"
        title="Resize sidebar"
      />
    </aside>
  );
}
