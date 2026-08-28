/* What is going on inside one workspace.
 *
 * The landing screen answers three questions before the analyst has to click:
 * what is here, what needs attention, and what happened recently. Everything on
 * it is a link into the screen that acts on it — an overview that only reports
 * makes the reader hunt for the follow-up.
 */

import React, { useMemo } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bot,
  Clock3,
  Database,
  FolderOpen,
  Play,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  Badge,
  EmptyState,
  KpiCard,
  KpiRow,
  PageHeader,
  Panel,
  StatStrip,
} from "../shared/ui.jsx";
import { formatDateTime } from "../results/utils/reportMetrics.js";

export function WorkspaceOverviewView({
  workspace,
  detail,
  reports = [],
  hitlRecords = [],
  agentRuns = [],
  onNavigate,
  onOpenReport,
  onNewProfiling,
}) {
  const pendingHitl = useMemo(
    () => hitlRecords.filter((record) => record.status === "pending"),
    [hitlRecords],
  );
  const piiReviews = useMemo(
    () => pendingHitl.filter((record) => record.type === "pii_masking_policy"),
    [pendingHitl],
  );
  const recentReports = useMemo(() => reports.slice(0, 6), [reports]);
  const criticalTotal = reports.reduce((total, report) => total + (report.critical_count || 0), 0);
  const warningTotal = reports.reduce((total, report) => total + (report.warning_count || 0), 0);
  const folders = detail?.folders || [];

  return (
    <section className="workspace-overview">
      <PageHeader
        eyebrow="Workspace"
        title={workspace?.name || "Workspace"}
        description={workspace?.description || "Sources, profiling runs, reports and reviews for this workspace."}
        actions={
          <button className="primary-button" type="button" onClick={onNewProfiling}>
            <Play size={15} /> New profiling run
          </button>
        }
      />

      <KpiRow aria-label="Workspace totals">
        <KpiCard label="Reports" value={reports.length} icon={BarChart3} />
        <KpiCard label="Sources" value={detail?.source_count ?? uniqueSources(reports)} icon={Database} />
        <KpiCard label="Critical findings" value={criticalTotal} tone={criticalTotal ? "bad" : ""} icon={AlertTriangle} />
        <KpiCard label="Pending review" value={pendingHitl.length} tone={pendingHitl.length ? "warn" : ""} icon={ShieldCheck} />
      </KpiRow>

      <div className="workspace-overview-grid">
        <Panel
          title="Needs your attention"
          description="Decisions the agent is not allowed to make on its own."
          aside={`${pendingHitl.length} open`}
          actions={
            pendingHitl.length ? (
              <button className="link-button" type="button" onClick={() => onNavigate?.("review")}>
                Open review <ArrowRight size={13} />
              </button>
            ) : null
          }
        >
          {pendingHitl.length ? (
            <>
              {piiReviews.length ? (
                <StatStrip
                  items={[
                    { label: "PII classifications", value: piiReviews.length, tone: "warning" },
                    { label: "other decisions", value: pendingHitl.length - piiReviews.length },
                  ]}
                />
              ) : null}
              <ul className="overview-list">
                {pendingHitl.slice(0, 5).map((record) => (
                  <li key={record.id}>
                    <span className="overview-list-main">
                      {record.type === "pii_masking_policy" ? <ShieldAlert size={14} /> : <AlertTriangle size={14} />}
                      <div>
                        <strong>{record.table || record.source}</strong>
                        <small>{record.type.replace(/_/g, " ")}</small>
                      </div>
                    </span>
                    <Badge tone={record.severity === "critical" ? "critical" : "warning"}>{record.severity}</Badge>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyState
              icon={ShieldCheck}
              size="compact"
              title="Nothing waiting"
              description="Every proposed classification and key candidate has been reviewed."
            />
          )}
        </Panel>

        <Panel
          title="Recent reports"
          aside={`${reports.length} total`}
          actions={
            reports.length ? (
              <button className="link-button" type="button" onClick={() => onNavigate?.("reports")}>
                All reports <ArrowRight size={13} />
              </button>
            ) : null
          }
        >
          {recentReports.length ? (
            <ul className="overview-list">
              {recentReports.map((report) => (
                <li key={report.run_id}>
                  <button className="overview-list-main as-button" type="button" onClick={() => onOpenReport?.(report.run_id)}>
                    <BarChart3 size={14} />
                    <div>
                      <strong>{report.source_name}</strong>
                      <small>
                        {report.row_count?.toLocaleString?.("en-US") ?? report.row_count} rows ·{" "}
                        {report.column_count} columns · {formatDateTime(report.created_at)}
                      </small>
                    </div>
                  </button>
                  <div className="overview-list-badges">
                    {report.critical_count ? <Badge tone="critical">{report.critical_count}</Badge> : null}
                    {report.warning_count ? <Badge tone="warning">{report.warning_count}</Badge> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={BarChart3}
              size="compact"
              title="No reports yet"
              description="Run profiling on a file or a database table to produce the first one."
              action={
                <button className="primary-button" type="button" onClick={onNewProfiling}>
                  Start profiling
                </button>
              }
            />
          )}
        </Panel>

        <Panel
          title="Folders"
          aside={`${folders.length} folder(s)`}
          actions={
            <button className="link-button" type="button" onClick={() => onNavigate?.("workspaces")}>
              Manage <ArrowRight size={13} />
            </button>
          }
        >
          {folders.length ? (
            <ul className="overview-list compact">
              {folders.map((folder) => (
                <li key={folder.id}>
                  <span className="overview-list-main">
                    <FolderOpen size={14} />
                    <div>
                      <strong>{folder.name}</strong>
                      <small>{folder.report_count} report(s), {folder.artifact_count} artifact(s)</small>
                    </div>
                  </span>
                  {folder.is_default ? <Badge tone="neutral">default</Badge> : null}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={FolderOpen} size="compact" title="No folders" description="Create folders to organise saved reports." />
          )}
        </Panel>

        <Panel
          title="Recent runs"
          aside={`${agentRuns.length} run(s)`}
          actions={
            agentRuns.length ? (
              <button className="link-button" type="button" onClick={() => onNavigate?.("history")}>
                All runs <ArrowRight size={13} />
              </button>
            ) : null
          }
        >
          {agentRuns.length ? (
            <ul className="overview-list compact">
              {agentRuns.slice(0, 6).map((run) => (
                <li key={run.run_id}>
                  <span className="overview-list-main">
                    <Clock3 size={14} />
                    <div>
                      <strong>{run.source_name}</strong>
                      <small>{run.source_type} · {formatDateTime(run.started_at)}</small>
                    </div>
                  </span>
                  <Badge tone={run.status === "completed" ? "success" : run.status === "failed" ? "critical" : "neutral"}>
                    {run.status}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Clock3} size="compact" title="No runs yet" />
          )}
        </Panel>
      </div>

      <Panel title="Ask the Agent" description="Question the reports in this workspace, or describe the profiling you want next.">
        <div className="overview-agent-row">
          <Bot size={18} />
          <p>
            The Agent reads the saved reports in this workspace, explains findings, and can configure a
            profiling run from a sentence or an uploaded requirement document.
          </p>
          <button className="secondary-button" type="button" onClick={() => onNavigate?.("agent")}>
            Open Agent <ArrowRight size={13} />
          </button>
        </div>
      </Panel>

      {warningTotal ? (
        <p className="helper-text">
          {warningTotal} warning-level finding(s) across this workspace. Open a report to see which
          columns they belong to.
        </p>
      ) : null}
    </section>
  );
}

function uniqueSources(reports) {
  return new Set(reports.map((report) => report.source_name)).size;
}
