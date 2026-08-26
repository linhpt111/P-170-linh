import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Folder,
  FolderOpen,
  FolderPlus,
  ListFilter,
  Search,
  ShieldCheck,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { Badge, EmptyState, LoadingState } from "../shared/ui.jsx";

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
  const [searchQuery, setSearchQuery] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [sortOrder, setSortOrder] = useState("newest");
  const folders = detail?.folders || [];
  const activeFolderId = selectedFolderId || folders[0]?.id || null;
  const activeFolder = folders.find((folder) => folder.id === activeFolderId) || folders[0] || null;

  const folderItems = useMemo(() => {
    const reports = (detail?.reports || [])
      .filter((report) => !activeFolderId || report.folder_id === activeFolderId)
      .map((report) => ({ ...report, kind: "profile_report", key: `r-${report.run_id}` }));
    const artifacts = (detail?.artifacts || [])
      .filter((artifact) => !activeFolderId || artifact.folder_id === activeFolderId)
      .map((artifact) => ({ ...artifact, key: `a-${artifact.id}` }));
    return [...reports, ...artifacts];
  }, [detail, activeFolderId]);

  const visibleItems = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return folderItems
      .filter((item) => kindFilter === "all" || item.kind === kindFilter)
      .filter((item) => {
        if (!normalizedQuery) return true;
        const kindLabel = KIND_META[item.kind]?.label || item.kind;
        return [item.name, item.source_name, item.source_type, kindLabel]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(normalizedQuery));
      })
      .sort((left, right) => {
        if (sortOrder === "oldest") return String(left.created_at).localeCompare(String(right.created_at));
        if (sortOrder === "name") {
          const leftName = left.source_name || left.name || "";
          const rightName = right.source_name || right.name || "";
          return leftName.localeCompare(rightName);
        }
        return String(right.created_at).localeCompare(String(left.created_at));
      });
  }, [folderItems, kindFilter, searchQuery, sortOrder]);

  const hasActiveFilters = Boolean(searchQuery.trim() || kindFilter !== "all");

  async function submitFolder(event) {
    event.preventDefault();
    if (!folderName.trim()) return;
    await onCreateFolder?.(folderName.trim());
    setFolderName("");
    setCreating(false);
  }

  return (
    <section className="workspace-detail">
      <header className="workspace-library-header">
        <div className="workspace-library-title">
          <span className="ui-eyebrow">Workspace library</span>
          <h1>Workspace items</h1>
          <p>Browse profiling reports, exports, and statistical analysis saved in this workspace.</p>
        </div>
        <div className="workspace-library-metrics" aria-label="Workspace item summary">
          <SummaryMetric icon={FileText} label="Reports" value={detail?.report_count ?? 0} tone="info" />
          <SummaryMetric icon={Database} label="Sources" value={detail?.source_count ?? 0} />
          <SummaryMetric icon={AlertTriangle} label="Warnings" value={detail?.warning_count ?? 0} tone={detail?.warning_count ? "warning" : ""} />
          <SummaryMetric icon={ShieldAlert} label="Critical" value={detail?.critical_count ?? 0} tone={detail?.critical_count ? "critical" : ""} />
          <SummaryMetric icon={ShieldCheck} label="Pending" value={detail?.hitl_pending_count ?? 0} tone={detail?.hitl_pending_count ? "warning" : ""} />
        </div>
      </header>

      <div className="workspace-folder-layout">
        <nav className="workspace-folder-rail" aria-label="Workspace folders">
          <div className="workspace-folder-rail-head">
            <span>Folders <small>{folders.length}</small></span>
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
          <div className="workspace-library-toolbar">
            <div className="workspace-active-folder">
              <span className="workspace-active-folder-icon"><FolderOpen size={17} /></span>
              <div>
                <strong title={activeFolder?.name || "Workspace items"}>{activeFolder?.name || "Workspace items"}</strong>
                <small>{folderItems.length} {folderItems.length === 1 ? "item" : "items"}</small>
              </div>
            </div>
            <div className="workspace-item-controls">
              <div className="workspace-item-search">
                <Search size={15} />
                <input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search items"
                  aria-label="Search workspace items"
                />
                {searchQuery ? (
                  <button type="button" onClick={() => setSearchQuery("")} aria-label="Clear item search" title="Clear search">
                    <X size={14} />
                  </button>
                ) : null}
              </div>
              <label className="workspace-control-select" title="Filter item type">
                <ListFilter size={15} />
                <select value={kindFilter} onChange={(event) => setKindFilter(event.target.value)} aria-label="Filter workspace item type">
                  <option value="all">All types</option>
                  <option value="profile_report">Data profiles</option>
                  <option value="pdf_report">PDF exports</option>
                  <option value="statistical_test">Statistical tests</option>
                </select>
              </label>
              <label className="workspace-control-select" title="Sort workspace items">
                <ArrowUpDown size={15} />
                <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} aria-label="Sort workspace items">
                  <option value="newest">Newest</option>
                  <option value="oldest">Oldest</option>
                  <option value="name">Name</option>
                </select>
              </label>
            </div>
          </div>

          {loading && !folderItems.length ? (
            <LoadingState label="Loading workspace contents..." size="compact" />
          ) : visibleItems.length ? (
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
                  {visibleItems.map((item) =>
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
          ) : folderItems.length && hasActiveFilters ? (
            <EmptyState
              icon={Search}
              title="No matching items"
              description="Try another search term or clear the current type filter."
              action={(
                <button className="secondary-button compact-action" type="button" onClick={() => { setSearchQuery(""); setKindFilter("all"); }}>
                  Clear filters
                </button>
              )}
            />
          ) : (
            <EmptyState
              icon={FolderOpen}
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

function SummaryMetric({ icon: Icon, label, value, tone = "" }) {
  return (
    <span className={`workspace-library-metric ${tone}`}>
      <Icon size={15} />
      <span><b>{formatNumber(value)}</b><small>{label}</small></span>
    </span>
  );
}

function ReportRow({ report, folders, onOpenReport, onMoveReportToFolder, onExportPdf }) {
  const SourceIcon = pickSourceIcon(report.source_type, report.source_name);
  return (
    <tr>
      <td className="truncate" title={report.source_name}>
        <span className="workspace-report-source">
          <span className="workspace-item-icon profile"><SourceIcon size={15} /></span>
          <span className="workspace-item-copy">
            <strong>{report.source_name}</strong>
            <small>{report.source_type || "Profiled source"}</small>
          </span>
        </span>
      </td>
      <td className="truncate">
        <Badge tone="info" pill={false} title={report.source_type}>Data profile</Badge>
      </td>
      <td className="nowrap-cell num-cell">{formatNumber(report.row_count)} x {formatNumber(report.column_count)}</td>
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
          <button
            className="secondary-button compact-action icon-action"
            type="button"
            onClick={() => onOpenReport?.(report.run_id)}
            title={`Open ${report.source_name}`}
            aria-label={`Open ${report.source_name}`}
          >
            <ExternalLink size={13} />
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
        <span className="workspace-report-source">
          <span className={`workspace-item-icon ${artifact.kind}`}><Icon size={15} /></span>
          <span className="workspace-item-copy">
            <strong>{artifact.name}</strong>
            <small>{artifact.source_name ? `From ${artifact.source_name}` : "Saved workspace artifact"}</small>
          </span>
        </span>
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
            <button
              className="secondary-button compact-action icon-action"
              type="button"
              onClick={() => onOpenArtifact?.(artifact)}
              title={`View ${artifact.name}`}
              aria-label={`View ${artifact.name}`}
            >
              <Eye size={13} />
            </button>
          )}
          <button
            className="secondary-button compact-action icon-action"
            type="button"
            onClick={() => onDeleteArtifact?.(artifact)}
            aria-label={`Delete ${artifact.name}`}
            title={`Delete ${artifact.name}`}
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
