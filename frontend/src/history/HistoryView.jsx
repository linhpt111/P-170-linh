import React from "react";
import { BarChart3, Clock3, Database, MessageSquareText } from "lucide-react";
import { EmptyState, KpiCard, KpiRow, PageHeader, Panel } from "../shared/ui.jsx";

export function HistoryView({
  history = [],
  profileReports = [],
  conversations = [],
  agentRuns = [],
  openStoredReport,
  selectConversation,
  setActiveView,
}) {
  const chatRuns = agentRuns.filter((run) => run.source_type === "chat");

  function openConversation(id) {
    selectConversation?.(id);
    setActiveView?.("agent");
  }

  return (
    <section className="history-page">
      <PageHeader
        eyebrow="Audit history"
        title="History"
        description="Review saved reports, profiling runs, and Agent conversations within this workspace."
      />

      <KpiRow className="history-summary-grid">
        <KpiCard icon={BarChart3} label="Saved reports" value={profileReports.length} tone="info" />
        <KpiCard icon={Database} label="Session jobs" value={history.length} />
        <KpiCard icon={MessageSquareText} label="Conversations" value={conversations.length} />
        <KpiCard icon={Clock3} label="Chat runs" value={chatRuns.length} />
      </KpiRow>

      <div className="history-grid">
        <Panel className="history-list-panel" title="Profiling reports" aside={`${profileReports.length} reports`} bodyClassName="flush">
          {profileReports.length ? (
            <div className="history-list">
              {profileReports.map((report) => (
                <button
                  className="history-row-card"
                  type="button"
                  key={report.run_id}
                  onClick={() => openStoredReport?.(report.run_id)}
                >
                  <div>
                    <h4 title={report.source_name}>{report.source_name}</h4>
                    <p>{report.source_type} / {formatDate(report.created_at)}</p>
                  </div>
                  <div className="history-row-meta">
                    <span>{formatNumber(report.row_count)} rows</span>
                    <span>{report.column_count} columns</span>
                    <span>{report.warning_count} warnings</span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState size="flush" icon={BarChart3} title="No saved reports" description="Reports appear here after a profiling run is saved." />
          )}
        </Panel>

        <Panel className="history-list-panel" title="Chat history" aside={`${conversations.length} conversations`} bodyClassName="flush">
          {conversations.length ? (
            <div className="history-list">
              {conversations.map((conversation) => (
                <button
                  className="history-row-card"
                  type="button"
                  key={conversation.id}
                  onClick={() => openConversation(conversation.id)}
                >
                  <div>
                    <h4 title={conversation.title}>{conversation.title}</h4>
                    <p>{formatDate(conversation.updated_at)}</p>
                  </div>
                  <div className="history-row-meta">
                    <span>{conversation.message_count || 0} messages</span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState size="flush" icon={MessageSquareText} title="No conversations" description="Agent conversations appear here for audit and review." />
          )}
        </Panel>
      </div>
    </section>
  );
}

function formatNumber(value) {
  if (value === null || value === undefined) return "-";
  return Number(value).toLocaleString("en-US");
}

function formatDate(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}
