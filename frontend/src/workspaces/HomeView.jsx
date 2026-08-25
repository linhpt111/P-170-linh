import React from "react";
import {
  AlertTriangle,
  ArrowRight,
  Clock3,
  Database,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Layers3,
} from "lucide-react";
import { EmptyState, PageHeader, Panel, StatStrip } from "../shared/ui.jsx";

// Fabric-style landing page: create a workspace, then pick up where you left off.
export function HomeView({
  workspaces = [],
  recentReports = [],
  onCreateWorkspace,
  onOpenWorkspace,
  onOpenReport,
  onOpenAllWorkspaces,
}) {
  const workspaceById = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
  const totals = workspaces.reduce(
    (sum, workspace) => ({
      reports: sum.reports + (workspace.report_count || 0),
      warnings: sum.warnings + (workspace.warning_count || 0),
      pending: sum.pending + (workspace.hitl_pending_count || 0),
    }),
    { reports: 0, warnings: 0, pending: 0 },
  );

  return (
    <section className="home-page">
      <PageHeader
        eyebrow="Data profiling"
        title="Start in a workspace"
        description="Group your files and databases into project clusters. Profiling runs, statistical tests, and PDF exports are filed in the workspace folder you choose."
        actions={(
          <>
            <button className="primary-button" type="button" onClick={onCreateWorkspace}>
              <FolderPlus size={16} /> New workspace
            </button>
            <button className="secondary-button" type="button" onClick={onOpenAllWorkspaces}>
              <Layers3 size={16} /> All workspaces
            </button>
          </>
        )}
      />

      <StatStrip
        items={[
          { label: `workspace${workspaces.length === 1 ? "" : "s"}`, value: workspaces.length },
          { label: `report${totals.reports === 1 ? "" : "s"}`, value: totals.reports },
          { label: "warnings", value: totals.warnings, tone: totals.warnings ? "warning" : "" },
          { label: "pending reviews", value: totals.pending, tone: totals.pending ? "warning" : "" },
        ]}
      />

      <div className="home-grid">
        <Panel title="Your workspaces" aside={`${workspaces.length} total`} bodyClassName="flush">
          {workspaces.length ? (
            <div className="home-workspace-list">
              {workspaces.map((workspace) => (
                <button
                  key={workspace.id}
                  className="home-workspace-row"
                  type="button"
                  onClick={() => onOpenWorkspace?.(workspace.id)}
                >
                  <span className={`workspace-swatch ${workspace.color || "slate"}`}><Layers3 size={15} /></span>
                  <span className="home-workspace-copy">
                    <strong title={workspace.name}>{workspace.name}</strong>
                    <small title={workspace.description}>{workspace.description || "No description"}</small>
                  </span>
                  <span className="home-workspace-meta">
                    <b>{workspace.report_count || 0}</b> reports
                    {workspace.warning_count ? <i className="warning">{workspace.warning_count} warn</i> : null}
                  </span>
                  <ArrowRight size={15} />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              size="flush"
              title="No workspaces yet"
              description="Create your first project cluster to start profiling."
              action={(
                <button className="primary-button compact-action" type="button" onClick={onCreateWorkspace}>
                  <FolderPlus size={14} /> New workspace
                </button>
              )}
            />
          )}
        </Panel>

        <Panel
          title="Recent activity"
          aside={recentReports.length ? `Last ${Math.min(recentReports.length, 8)}` : "Nothing yet"}
          bodyClassName="flush"
        >
          {recentReports.length ? (
            <div className="home-recent-list">
              {recentReports.slice(0, 8).map((report) => {
                const Icon = pickIcon(report.source_type, report.source_name);
                const workspace = workspaceById.get(report.workspace_id);
                return (
                  <button
                    key={report.run_id}
                    className="home-recent-row"
                    type="button"
                    onClick={() => onOpenReport?.(report.run_id)}
                  >
                    <Icon size={15} />
                    <span className="home-recent-copy">
                      <strong title={report.source_name}>{report.source_name}</strong>
                      <small>
                        {workspace?.name || report.workspace_id} &bull; {formatNumber(report.row_count)} rows &bull;{" "}
                        {report.column_count} cols
                      </small>
                    </span>
                    <span className="home-recent-meta">
                      {report.critical_count ? (
                        <i className="critical"><AlertTriangle size={11} /> {report.critical_count}</i>
                      ) : null}
                      {report.warning_count ? <i className="warning">{report.warning_count} warn</i> : null}
                      <time><Clock3 size={11} /> {formatDate(report.created_at)}</time>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState
              size="flush"
              title="No profiling runs yet"
              description="Open a workspace and run your first profile."
            />
          )}
        </Panel>
      </div>
    </section>
  );
}

function pickIcon(sourceType = "", sourceName = "") {
  const text = `${sourceType} ${sourceName}`.toLowerCase();
  if (text.includes("excel") || text.includes("xlsx") || text.includes("sheet")) return FileSpreadsheet;
  if (text.includes("sql") || text.includes("postgres") || text.includes("trino") || text.includes("table")) return Database;
  return FileText;
}

function formatNumber(value) {
  if (value === null || value === undefined) return "-";
  return Number(value).toLocaleString("en-US");
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "-");
  return date.toLocaleString("en-US", { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}
