import React from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Database,
  Layers3,
  MessageSquareText,
  Rows3,
  ShieldCheck,
} from "lucide-react";
import { Badge, DataTable, EmptyState, KpiCard, KpiRow, PageHeader, Panel } from "../shared/ui.jsx";

export function DashboardView({ result, history = [], profileReports = [], agentRuns = [], hitlRecords = [], onOpenReports, onOpenWorkspace }) {
  const hasProfile = Boolean(result?.source && result?.dataset_summary);
  const pendingRecords = hitlRecords.filter((item) => item.status === "pending");
  const profileRuns = agentRuns.filter((run) => run.source_type !== "chat");
  const recentActivity = agentRuns.slice(0, 6);
  const datasetCount = profileReports.length || new Set(profileRuns.map((run) => run.source_name)).size;
  const rowsProfiled = profileReports.length
    ? profileReports.reduce((total, report) => total + Number(report.row_count || 0), 0)
    : profileRuns.reduce((total, run) => total + Number(run.metrics?.rows_profiled || 0), 0);
  const warningCount = profileReports.length
    ? profileReports.reduce((total, report) => total + Number(report.warning_count || 0), 0)
    : profileRuns.reduce((total, run) => total + Number(run.metrics?.warnings_count || 0), 0);

  return (
    <section className="dashboard-page">
      <PageHeader
        eyebrow="Overview"
        title="Overview Dashboard"
        description="Monitor profiling activity, data quality signals, and decisions that need review."
        actions={hasProfile ? (
          <button className="secondary-button" type="button" onClick={onOpenReports}>
            Open latest report <ArrowRight size={15} />
          </button>
        ) : null}
      />

      <KpiRow className="dashboard-kpi-grid" aria-label="Profiling operations overview">
        <KpiCard icon={Layers3} label="Profiled sources" value={datasetCount} tone="info" />
        <KpiCard icon={Rows3} label="Rows processed" value={rowsProfiled} />
        <KpiCard icon={AlertTriangle} label="Warnings" value={warningCount} tone={warningCount ? "warn" : ""} />
        <KpiCard icon={ShieldCheck} label="Pending review" value={pendingRecords.length} tone={pendingRecords.length ? "warn" : "good"} />
      </KpiRow>

      <div className="dashboard-content-grid">
        <Panel
          className="dashboard-jobs-panel"
          title="Recent profiling jobs"
          description="Latest datasets processed by the profiling workflow."
          aside={profileRuns.length ? `${profileRuns.length} jobs` : "No jobs yet"}
          bodyClassName="flush"
        >
          {profileRuns.length ? <RecentJobs runs={profileRuns} history={history} /> : (
            <EmptyState
              size="flush"
              icon={Database}
              title="No profiling runs yet"
              description="Open a workspace to upload files or connect a data source."
              action={(
                <button className="primary-button compact-action" type="button" onClick={onOpenWorkspace}>
                  Open workspace <ArrowRight size={14} />
                </button>
              )}
            />
          )}
        </Panel>

        <Panel
          className="dashboard-activity-panel"
          title="Agent activity"
          description="Profiling and assistant runs tracked for audit."
          aside={`${profileRuns.length} profile runs`}
          bodyClassName="flush"
        >
          {recentActivity.length ? <AgentActivity runs={recentActivity} /> : (
            <EmptyState size="flush" icon={Activity} title="No agent activity" description="Runs and trace status appear after processing starts." />
          )}
        </Panel>
      </div>

      {pendingRecords.length ? <PendingReviews records={pendingRecords.slice(0, 6)} /> : null}
    </section>
  );
}

function RecentJobs({ runs, history }) {
  const historyBySource = new Map(history.map((job) => [job.sourceName, job]));
  return (
    <DataTable
      className="dashboard-table"
      minWidth={640}
      caption="Recent profiling jobs"
      columns={[
        { label: "Source", width: "42%" },
        { label: "Rows", align: "right" },
        { label: "Columns", align: "right" },
        "Status",
        "Started",
      ]}
    >
      {runs.slice(0, 7).map((run) => {
        const localJob = historyBySource.get(run.source_name);
        return (
          <tr key={run.run_id}>
            <td><strong className="ui-truncate" title={run.source_name}>{run.source_name}</strong></td>
            <td className="ui-num">{formatNumber(run.metrics?.rows_profiled ?? localJob?.rowCount)}</td>
            <td className="ui-num">{run.metrics?.columns_profiled ?? localJob?.columnCount ?? "-"}</td>
            <td><Badge tone={statusTone(run.status)}>{translateStatus(run.status)}</Badge></td>
            <td className="ui-nowrap">{formatDate(run.started_at)}</td>
          </tr>
        );
      })}
    </DataTable>
  );
}

function AgentActivity({ runs }) {
  return (
    <div className="agent-activity-list">
      {runs.map((run) => {
        const isChat = run.source_type === "chat";
        const Icon = isChat ? MessageSquareText : Activity;
        return (
          <div className="agent-activity-row" key={run.run_id}>
            <span className={`agent-activity-icon ${isChat ? "chat" : "profile"}`}><Icon size={15} /></span>
            <div className="agent-activity-copy">
              <strong title={isChat ? "Assistant conversation" : run.source_name}>{isChat ? "Assistant conversation" : run.source_name}</strong>
              <span>{isChat ? "Chat run" : "Profiling run"} / {formatDate(run.started_at)}</span>
            </div>
            <Badge tone={statusTone(run.status)}>{translateStatus(run.status)}</Badge>
          </div>
        );
      })}
    </div>
  );
}

function PendingReviews({ records }) {
  return (
    <Panel
      className="dashboard-review-panel"
      title="Pending reviews"
      description="Agent proposals that need confirmation before becoming trusted metadata."
      aside={`Showing ${records.length}`}
      bodyClassName="flush"
    >
      <div className="dashboard-review-list">
        {records.map((record) => (
          <div key={record.id}>
            <ShieldCheck size={15} />
            <strong title={humanize(record.type)}>{humanize(record.type)}</strong>
            <span title={record.evidence}>{record.source} / {record.columns?.join(", ") || record.table || "Dataset"}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function formatNumber(value) {
  if (value === null || value === undefined || value === "-") return "-";
  return Number(value).toLocaleString();
}

function formatDate(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function humanize(value = "Review") {
  return value.replaceAll("_", " ").replace(/^./, (character) => character.toUpperCase());
}

function translateStatus(status = "") {
  const labels = {
    completed: "Completed",
    failed: "Failed",
    running: "Running",
    pending: "Pending",
    queued: "Queued",
    cancelled: "Cancelled",
    canceled: "Canceled",
  };
  return labels[status] || status || "Unknown";
}

function statusTone(status) {
  if (status === "completed") return "success";
  if (status === "failed" || status === "cancelled" || status === "canceled") return "critical";
  if (status === "running") return "info";
  return "warning";
}
