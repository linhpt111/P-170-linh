import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Folder,
  FolderPlus,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { Badge, EmptyState, LoadingState, StatStrip } from "../shared/ui.jsx";

const KIND_META = {
  profile_report: { label: "Profiling report", icon: FileText },
  pdf_report: { label: "PDF export", icon: Download },
  statistical_test: { label: "Statistical test", icon: FlaskConical },
};

export function WorkspaceDetailPanel({
  detail,
  loading,
  workspaces = [],
  selectedFolderId,
  onSelectFolder,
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
  const [creating, setCreating] = useState(false);
  const [folderName, setFolderName] = useState("");
  const folders = detail?.folders || [];
  const activeFolderId = selectedFolderId || folders[0]?.id || null;

  const items = useMemo(() => {
    const reports = (detail?.reports || [])
      .filter((report) => !activeFolderId || report.folder_id === activeFolderId)
      .map((report) => ({ ...report, kind: "profile_report", key: `r-${report.run_id}` }));
    const artifacts = (detail?.artifacts || [])
      .filter((artifact) => !activeFolderId || artifact.folder_id === activeFolderId)
      .map((artifact) => ({ ...artifact, key: `a-${artifact.id}` }));
    return [...reports, ...artifacts].sort((left, right) =>
      String(right.created_at).localeCompare(String(left.created_at)),
    );
  }, [detail, activeFolderId]);

  async function submitFolder(event) {
    event.preventDefault();
    if (!folderName.trim()) return;
    await onCreateFolder?.(folderName.trim());
    setFolderName("");
    setCreating(false);
  }

  return (
    <section className="workspace-detail">
      <StatStrip
        items={[
          { label: "reports", value: detail?.report_count ?? 0 },
          { label: "sources", value: detail?.source_count ?? 0 },
          { label: "warnings", value: detail?.warning_count ?? 0, tone: detail?.warning_count ? "warning" : "" },
          { label: "critical", value: detail?.critical_count ?? 0, tone: detail?.critical_count ? "critical" : "" },
          { label: "pending reviews", value: detail?.hitl_pending_count ?? 0, tone: detail?.hitl_pending_count ? "warning" : "" },
        ]}
      />

      <div className="workspace-folder-layout">
        <nav className="workspace-folder-rail" aria-label="Workspace folders">
          <div className="workspace-folder-rail-head">
            <span>Folders</span>
            <button type="button" onClick={() => setCreating((value) => !value)} aria-label="New folder" title="New folder">
              {creating ? <X size={14} /> : <FolderPlus size={14} />}
            </button>
          </div>
          {creating ? (
            <form className="workspace-folder-form" onSubmit={submitFolder}>
              <input
                value={folderName}
                onChange={(event) => setFolderName(event.target.value)}
                placeholder="Folder name"
                aria-label="Folder name"
                autoFocus
              />
              <button className="primary-button compact-action" type="submit" disabled={!folderName.trim()}>Add</button>
            </form>
          ) : null}
          {folders.map((folder) => (
            <div className={`workspace-folder-row ${folder.id === activeFolderId ? "active" : ""}`} key={folder.id}>
              <button type="button" onClick={() => onSelectFolder?.(folder.id)}>
                <Folder size={14} />
                <span title={folder.name}>{folder.name}</span>
                <b>{folder.report_count + folder.artifact_count}</b>
              </button>
              {folder.is_default ? null : (
                <button
                  className="workspace-folder-delete"
                  type="button"
                  onClick={() => onDeleteFolder?.(folder)}
                  aria-label={`Delete folder ${folder.name}`}
                  title="Delete folder (contents move to General)"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
        </nav>

        <div className="workspace-folder-content">
          {loading && !items.length ? (
            <LoadingState label="Loading workspace contents..." size="compact" />
          ) : items.length ? (
            <div className="table-wrap">
              <table className="fabric-report-table workspace-report-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Kind</th>
                    <th>Size</th>
                    <th>Issues</th>
                    <th>Saved</th>
                    <th>Folder</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) =>
                    item.kind === "profile_report" ? (
                      <ReportRow
                        key={item.key}
                        report={item}
                        folders={folders}
                        onOpenReport={onOpenReport}
                        onMoveReportToFolder={onMoveReportToFolder}
                        onExportPdf={onExportPdf}
                      />
                    ) : (
                      <ArtifactRow
                        key={item.key}
                        artifact={item}
                        onOpenArtifact={onOpenArtifact}
                        onDownloadArtifact={onDownloadArtifact}
                        onDeleteArtifact={onDeleteArtifact}
                      />
                    ),
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="This folder is empty"
              description="Profile a source into this workspace, export a report to PDF, or save a statistical test run and it will be filed here."
              action={(
                <span className="workspace-empty-actions">
                  <button className="primary-button compact-action" type="button" onClick={onNewItem}>
                    New item
                  </button>
                </span>
              )}
            />
          )}
        </div>
      </div>
    </section>
  );
}

function ReportRow({ report, folders, onOpenReport, onMoveReportToFolder, onExportPdf }) {
  const SourceIcon = pickSourceIcon(report.source_type, report.source_name);
  return (
    <tr>
      <td className="truncate" title={report.source_name}>
        <span className="workspace-report-source"><SourceIcon size={14} /> {report.source_name}</span>
      </td>
      <td className="truncate">
        <Badge tone="info" pill={false} title={report.source_type}>Data profile</Badge>
      </td>
      <td className="nowrap-cell num-cell">{formatNumber(report.row_count)} × {formatNumber(report.column_count)}</td>
      <td className="nowrap-cell num-cell">
        {report.warning_count ? (
          <span className="warn-cell"><AlertTriangle size={12} /> {report.warning_count}</span>
        ) : null}
        {report.critical_count ? (
          <span className="critical-cell"><ShieldAlert size={12} /> {report.critical_count}</span>
        ) : null}
        {!report.warning_count && !report.critical_count ? <span className="muted-table-value">clean</span> : null}
      </td>
      <td className="nowrap-cell">{formatDate(report.created_at)}</td>
      <td>
        <select
          value={report.folder_id || ""}
          onChange={(event) => onMoveReportToFolder?.(report, event.target.value)}
          aria-label={`Move ${report.source_name} to another folder`}
        >
          {folders.map((folder) => (
            <option key={folder.id} value={folder.id}>{folder.name}</option>
          ))}
        </select>
      </td>
      <td>
        <span className="hitl-table-actions">
          <button className="secondary-button compact-action" type="button" onClick={() => onOpenReport?.(report.run_id)}>
            Open
          </button>
          <button
            className="secondary-button compact-action icon-action"
            type="button"
            onClick={() => onExportPdf?.(report)}
            title="Save this report as a PDF in this folder"
            aria-label={`Export ${report.source_name} to PDF`}
          >
            <Download size={13} />
          </button>
        </span>
      </td>
    </tr>
  );
}

function ArtifactRow({ artifact, onOpenArtifact, onDownloadArtifact, onDeleteArtifact }) {
  const meta = KIND_META[artifact.kind] || KIND_META.pdf_report;
  const Icon = meta.icon;
  return (
    <tr className="workspace-artifact-row">
      <td className="truncate" title={artifact.source_name ? `${artifact.name} - from ${artifact.source_name}` : artifact.name}>
        <span className="workspace-report-source"><Icon size={14} /> {artifact.name}</span>
      </td>
      <td className="truncate">
        <Badge tone={artifact.kind === "pdf_report" ? "critical" : "info"} pill={false}>{meta.label}</Badge>
      </td>
      <td className="nowrap-cell num-cell workspace-artifact-meta">
        {artifact.size ? formatBytes(artifact.size) : <span className="empty-cell-mark">–</span>}
      </td>
      <td className="num-cell"><span className="empty-cell-mark">–</span></td>
      <td className="nowrap-cell">{formatDate(artifact.created_at)}</td>
      <td><span className="empty-cell-mark">–</span></td>
      <td>
        <span className="hitl-table-actions">
          {artifact.kind === "pdf_report" ? (
            <button
              className="secondary-button compact-action icon-action"
              type="button"
              onClick={() => onDownloadArtifact?.(artifact)}
              title={`Download ${artifact.name}`}
              aria-label={`Download ${artifact.name}`}
            >
              <Download size={13} />
            </button>
          ) : (
            <button className="secondary-button compact-action" type="button" onClick={() => onOpenArtifact?.(artifact)}>
              View
            </button>
          )}
          <button
            className="secondary-button compact-action"
            type="button"
            onClick={() => onDeleteArtifact?.(artifact)}
            aria-label={`Delete ${artifact.name}`}
          >
            <Trash2 size={13} />
          </button>
        </span>
      </td>
    </tr>
  );
}

function pickSourceIcon(sourceType = "", sourceName = "") {
  const text = `${sourceType} ${sourceName}`.toLowerCase();
  if (text.includes("excel") || text.includes("xlsx") || text.includes("sheet")) return FileSpreadsheet;
  if (text.includes("sql") || text.includes("postgres") || text.includes("trino") || text.includes("table")) return Database;
  return FileText;
}

function formatNumber(value) {
  if (value === null || value === undefined) return "-";
  return Number(value).toLocaleString("en-US");
}

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "-");
  return date.toLocaleString("en-US", { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}
