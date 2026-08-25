import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Clock3,
  FileText,
  FolderPlus,
  Layers3,
  MoreVertical,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { WorkspaceDetailPanel } from "./WorkspaceDetailPanel.jsx";
import { Badge, KpiCard, KpiRow, Modal, PageHeader } from "../shared/ui.jsx";

const WORKSPACE_COLORS = ["blue", "teal", "violet", "amber", "rose", "slate"];

export function WorkspacesView({
  workspaces = [],
  activeWorkspaceId,
  openWorkspaceId,
  workspaceDetail,
  detailLoading,
  selectedFolderId,
  onSelectFolder,
  onOpenWorkspace,
  onCloseWorkspace,
  onCreateWorkspace,
  onUpdateWorkspace,
  onDeleteWorkspace,
  onOpenReport,
  onMoveReportToFolder,
  onNewItem,
  onCreateFolder,
  onDeleteFolder,
  onExportPdf,
  onOpenArtifact,
  onDownloadArtifact,
  onDeleteArtifact,
}) {
  const [editing, setEditing] = useState(null);

  if (openWorkspaceId) {
    return (
      <section className="workspaces-page">
        <WorkspaceDetailPanel
          detail={workspaceDetail}
          loading={detailLoading}
          workspaces={workspaces}
          selectedFolderId={selectedFolderId}
          onSelectFolder={onSelectFolder}
          onOpenReport={onOpenReport}
          onMoveReportToFolder={onMoveReportToFolder}
          onNewItem={onNewItem}
          onCreateFolder={onCreateFolder}
          onDeleteFolder={onDeleteFolder}
          onExportPdf={onExportPdf}
          onOpenArtifact={onOpenArtifact}
          onDownloadArtifact={onDownloadArtifact}
          onDeleteArtifact={onDeleteArtifact}
        />
      </section>
    );
  }

  const totals = workspaces.reduce(
    (sum, workspace) => ({
      reports: sum.reports + (workspace.report_count || 0),
      warnings: sum.warnings + (workspace.warning_count || 0),
      pending: sum.pending + (workspace.hitl_pending_count || 0),
    }),
    { reports: 0, warnings: 0, pending: 0 },
  );

  return (
    <section className="workspaces-page">
      <PageHeader
        title="Workspaces"
        description="Group files and database sources into project clusters. Everything you profile lands in the workspace you have open."
        actions={(
          <button className="primary-button" type="button" onClick={() => setEditing({ mode: "create", name: "", description: "", color: "blue" })}>
            <FolderPlus size={16} /> New workspace
          </button>
        )}
      />

      <KpiRow>
        <KpiCard label="Workspaces" value={workspaces.length} icon={Layers3} />
        <KpiCard label="Reports" value={totals.reports} icon={FileText} />
        <KpiCard label="Warnings" value={totals.warnings} icon={AlertTriangle} tone={totals.warnings ? "warn" : ""} />
        <KpiCard label="Pending reviews" value={totals.pending} icon={ShieldCheck} tone={totals.pending ? "warn" : ""} />
      </KpiRow>

      <div className="workspace-grid">
        {workspaces.map((workspace) => (
          <WorkspaceCard
            key={workspace.id}
            workspace={workspace}
            isActive={workspace.id === activeWorkspaceId}
            onOpen={() => onOpenWorkspace?.(workspace.id)}
            onEdit={() => setEditing({ mode: "edit", ...workspace })}
            onDelete={() => onDeleteWorkspace?.(workspace)}
          />
        ))}
        <button
          className="workspace-create-card"
          type="button"
          onClick={() => setEditing({ mode: "create", name: "", description: "", color: "blue" })}
        >
          <span className="workspace-create-mark"><Plus size={20} /></span>
          <strong>Create new workspace</strong>
          <small>Start a new project cluster for a set of sources.</small>
        </button>
      </div>

      {editing ? (
        <WorkspaceDialog
          draft={editing}
          onClose={() => setEditing(null)}
          onSubmit={async (values) => {
            if (editing.mode === "create") await onCreateWorkspace?.(values);
            else await onUpdateWorkspace?.(editing.id, values);
            setEditing(null);
          }}
        />
      ) : null}
    </section>
  );
}

function WorkspaceCard({ workspace, isActive, onOpen, onEdit, onDelete }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <article className={`workspace-card ${isActive ? "active" : ""}`}>
      <div className="workspace-card-head">
        <span className={`workspace-swatch ${workspace.color}`}><Layers3 size={16} /></span>
        <div className="workspace-card-title">
          <strong title={workspace.name}>
            {workspace.name}
            {isActive ? <Badge tone="success">Active</Badge> : null}
          </strong>
          <small title={workspace.description}>{workspace.description || "No description"}</small>
        </div>
        {workspace.is_default ? null : (
          <div className="workspace-card-menu">
            <button
              type="button"
              onClick={() => setMenuOpen((value) => !value)}
              aria-label={`Actions for ${workspace.name}`}
              aria-expanded={menuOpen}
              title="Actions"
            >
              <MoreVertical size={15} />
            </button>
            {menuOpen ? (
              <div className="workspace-card-menu-list" role="menu">
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onEdit(); }}>
                  <Pencil size={13} /> Rename
                </button>
                <button type="button" role="menuitem" className="danger" onClick={() => { setMenuOpen(false); onDelete(); }}>
                  <Trash2 size={13} /> Delete
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      <p className="workspace-card-owner">
        {workspace.is_default ? (
          <><Sparkles size={12} /> System generated</>
        ) : (
          <><Clock3 size={12} /> {workspace.last_activity_at ? `Last run ${formatDate(workspace.last_activity_at)}` : "No profiling runs yet"}</>
        )}
      </p>

      <dl className="workspace-card-stats">
        <div><dt>Reports</dt><dd>{workspace.report_count || 0}</dd></div>
        <div><dt>Sources</dt><dd>{workspace.source_count || 0}</dd></div>
        <div className={workspace.warning_count ? "warn" : ""}>
          <dt>Warnings</dt><dd>{workspace.warning_count || 0}</dd>
        </div>
        <div className={workspace.hitl_pending_count ? "warn" : ""}>
          <dt>Pending</dt><dd>{workspace.hitl_pending_count || 0}</dd>
        </div>
      </dl>

      <button className="secondary-button workspace-open-button" type="button" onClick={onOpen}>
        Open workspace <ArrowRight size={14} />
      </button>
    </article>
  );
}

export function WorkspaceDialog({ draft, onClose, onSubmit }) {
  const [name, setName] = useState(draft.name || "");
  const [description, setDescription] = useState(draft.description || "");
  const [color, setColor] = useState(draft.color || "blue");
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onSubmit({ name: name.trim(), description: description.trim(), color });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={draft.mode === "create" ? "New workspace" : "Rename workspace"}
      onClose={onClose}
      asForm
      onSubmit={submit}
      footer={(
        <>
          <button className="secondary-button" type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit" disabled={saving || !name.trim()}>
            {saving ? "Saving..." : draft.mode === "create" ? "Create workspace" : "Save"}
          </button>
        </>
      )}
    >
        <label>
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Retail Analytics" autoFocus />
        </label>
        <label>
          Description
          <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What this project cluster covers" />
        </label>
        <fieldset className="workspace-color-row">
          <legend>Accent</legend>
          {WORKSPACE_COLORS.map((option) => (
            <button
              key={option}
              className={`workspace-swatch ${option} ${color === option ? "selected" : ""}`}
              type="button"
              onClick={() => setColor(option)}
              aria-label={option}
            />
          ))}
        </fieldset>
    </Modal>
  );
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}
