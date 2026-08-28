/* The Reports screen.
 *
 * Drawn from the same primitives as Dashboard, History and Review: a
 * PageHeader, a KpiRow of the figures, then rule-separated Panels. The bespoke
 * report chrome this file used to carry - its own stat cards, its own status
 * pill, its own section header, its own table and empty state - is gone; each
 * of those had a counterpart in shared/ui.jsx already.
 *
 * Data flow, tab ids, filters and handlers are unchanged.
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  ChevronDown,
  Clock3,
  FileWarning,
  FlaskConical,
  Lightbulb,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
  Wrench,
} from "lucide-react";
import { ColumnDetailPanel } from "./components/ColumnDetailPanel.jsx";
import { ColumnSummaryTable } from "./components/ColumnSummaryTable.jsx";
import { FindingsPanel } from "./components/FindingsPanel.jsx";
import { ReportEmptyState } from "./components/ReportEmptyState.jsx";
import {
  CleaningReportSection,
  InsightsReportSection,
  PiiReportSection,
  TestsReportSection,
  ValidationReportSection,
} from "./components/ReportSections.jsx";
import { useReportSelection } from "./hooks/useReportSelection.js";
import { requestJson } from "../services/api.js";
import {
  Badge,
  DataTable,
  EmptyState,
  KpiCard,
  KpiRow,
  PageHeader,
  Panel,
  StatStrip,
  Tabs,
} from "../shared/ui.jsx";
import {
  formatCompact,
  formatDateTime,
  formatMaybeNumber,
  getSourceIcon,
  getSourceName,
  getSourceType,
  groupFindingsByColumn,
} from "./utils/reportMetrics.js";

/* Tab order follows the flow that produced the report: what the data is, what
 * is in it, what is wrong with it, what was asserted, what was hidden, what to
 * do about it, and finally what still needs a human. */
const REPORT_TABS = [
  ["overview", "Overview", BarChart3, "overview"],
  ["columns", "Column Summary", Table2, "columns"],
  ["findings", "Findings", FileWarning, "findings"],
  ["validations", "Validation", SlidersHorizontal, "validations"],
  ["tests", "Hypothesis tests", FlaskConical, "tests"],
  ["pii", "PII & masking", ShieldAlert, "pii"],
  ["cleaning", "Cleaning", Wrench, "cleaning"],
  ["insights", "Insights", Lightbulb, "insights"],
  ["hitl", "HITL", ShieldCheck, "hitl"],
];

export function ResultsView({
  result,
  resultSources,
  selectedProfileIndex,
  setSelectedProfileIndex,
  quality,
  traceEvents = [],
  hitlRecords = [],
  decideHitl,
  savedReports = [],
  openStoredReport,
  apiBase,
  userId = "anonymous",
  onNewItem,
}) {
  const [activeTab, setActiveTab] = useState("overview");
  const selection = useReportSelection(result, resultSources, selectedProfileIndex, setSelectedProfileIndex);
  const activeResult = selection.activeResult;
  const columns = activeResult?.columns || [];
  const findings = activeResult?.findings || [];

  const findingsByColumn = useMemo(() => groupFindingsByColumn(findings), [findings]);
  const selectedColumn = useMemo(() => {
    const selected = columns.find((column) => column.name === selection.selectedColumnName);
    return selected || columns[0] || null;
  }, [columns, selection.selectedColumnName]);
  const sourceScopedHitl = useMemo(() => filterHitlForResult(hitlRecords, activeResult), [hitlRecords, activeResult]);
  const tabCounts = useMemo(() => ({
    overview: activeResult ? 1 : 0,
    columns: columns.length,
    findings: findings.length,
    // Validation counts failures, not rules: a passing rule is not a thing to go look at.
    validations: activeResult?.validation_summary?.failed || 0,
    tests: activeResult?.hypothesis_tests?.length || 0,
    pii: activeResult?.pii_summary?.detected_columns?.length || 0,
    cleaning: activeResult?.cleaning_recommendations?.length || 0,
    insights: activeResult?.agent_insights?.length || 0,
    hitl: sourceScopedHitl.filter((record) => record.status === "pending").length || sourceScopedHitl.length,
  }), [activeResult, columns.length, findings.length, sourceScopedHitl]);

  if (!activeResult) {
    return (
      <section className="report-page analytics-report-page">
        <ReportsPageHeader onNewItem={onNewItem} />
        <SavedReportsStrip reports={savedReports} openStoredReport={openStoredReport} />
        <ReportEmptyState onNewItem={onNewItem} />
      </section>
    );
  }

  return (
    <section className="report-page analytics-report-page">
      <ReportsPageHeader onNewItem={onNewItem} />
      <SavedReportsStrip reports={savedReports} openStoredReport={openStoredReport} />
      <ReportHero
        result={activeResult}
        sources={selection.sources}
        selectedIndex={selection.selectedProfileIndex}
        setSelectedIndex={selection.setSelectedProfileIndex}
      />
      <ReportTabs activeTab={activeTab} setActiveTab={setActiveTab} counts={tabCounts} />

      {activeTab === "overview" && (
        <OverviewTab result={activeResult} apiBase={apiBase} userId={userId} />
      )}
      {activeTab === "columns" && (
        <ColumnsTab
          columns={columns}
          findings={findings}
          findingsByColumn={findingsByColumn}
          selectedColumn={selectedColumn}
          selection={selection}
        />
      )}
      {activeTab === "findings" && <FindingsPanel findings={findings} columns={columns} />}
      {activeTab === "validations" && <ValidationReportSection result={activeResult} />}
      {activeTab === "tests" && <TestsReportSection result={activeResult} />}
      {activeTab === "pii" && <PiiReportSection result={activeResult} />}
      {activeTab === "cleaning" && <CleaningReportSection result={activeResult} />}
      {activeTab === "insights" && <InsightsReportSection result={activeResult} />}
      {activeTab === "hitl" && <HitlTab records={sourceScopedHitl} decideHitl={decideHitl} />}
    </section>
  );
}

function ReportsPageHeader({ onNewItem }) {
  return (
    <PageHeader
      eyebrow="Workspace reports"
      title="Reports"
      description="Inspect saved profiling output, findings, column health, and review decisions."
      actions={(
        <button className="secondary-button" type="button" onClick={onNewItem}>
          <Plus size={15} /> New item
        </button>
      )}
    />
  );
}

/* Identity and controls only. The figures moved to the KpiRow below, which is
 * how every other refined screen carries its numbers. */
function ReportHero({ result, sources, selectedIndex, setSelectedIndex }) {
  const metadata = result.profile_metadata || {};
  const sourceName = getSourceName(result);
  const sourceType = getSourceType(result);
  const SourceIcon = getSourceIcon(sourceType, sourceName);
  const warningCount = result.quality_summary?.warning_count || 0;
  const criticalCount = result.quality_summary?.critical_count || 0;
  const status = result.agent_run?.status || result.agent_status?.status || "completed";

  return (
    <>
      <header className="report-hero">
        <div className="report-hero-main">
          <span className="report-source-icon"><SourceIcon size={18} /></span>
          <div className="report-title-copy">
            <span className="ui-eyebrow">Data profiling report</span>
            <h2 title={sourceName}>{sourceName}</h2>
            <div className="report-meta-row">
              <span>{sourceType}</span>
              {metadata.engine ? <span>{metadata.engine}</span> : null}
              {metadata.profile_mode ? <span>{metadata.profile_mode}</span> : null}
              {metadata.sampled ? <span>{formatCompact(metadata.sample_size || 0)} sample rows</span> : null}
              {metadata.profiling_version ? <span>v{metadata.profiling_version}</span> : null}
              {metadata.generated_at ? <span><Clock3 size={12} /> {formatDateTime(metadata.generated_at)}</span> : null}
            </div>
          </div>
        </div>

        <div className="report-hero-controls">
          {sources.length > 1 ? (
            <label className="compact-select report-source-select">
              <span>Dataset</span>
              <select value={selectedIndex} onChange={(event) => setSelectedIndex(Number(event.target.value))}>
                {sources.map((source, index) => (
                  <option key={`${getSourceName(source)}-${index}`} value={index}>{getSourceName(source)}</option>
                ))}
              </select>
            </label>
          ) : null}
          <Badge tone={statusTone(status)}>{status}</Badge>
        </div>
      </header>

      <KpiRow aria-label="Dataset overview">
        <KpiCard label="Rows" value={formatCompact(result.dataset_summary?.row_count)} />
        <KpiCard label="Columns" value={formatCompact(result.dataset_summary?.column_count)} />
        <KpiCard label="Warnings" value={warningCount} tone={warningCount ? "warn" : ""} />
        <KpiCard label="Critical" value={criticalCount} tone={criticalCount ? "bad" : ""} />
      </KpiRow>
    </>
  );
}

function ReportTabs({ activeTab, setActiveTab, counts }) {
  const items = REPORT_TABS.map(([id, label, icon, countKey]) => ({
    id,
    label,
    icon,
    count: countKey ? counts?.[countKey] : undefined,
  }));
  return <Tabs items={items} activeId={activeTab} onSelect={setActiveTab} ariaLabel="Report sections" />;
}

function OverviewTab({ result, apiBase, userId }) {
  const critical = result.quality_summary?.critical_count || 0;
  const warning = result.quality_summary?.warning_count || 0;
  const metadata = result.profile_metadata || {};
  const datasetRows = [
    ["Source name", getSourceName(result)],
    ["Rows", formatMaybeNumber(result.dataset_summary?.row_count)],
    ["Columns", formatMaybeNumber(result.dataset_summary?.column_count)],
    ["Warnings", warning, "warning"],
    ["Critical", critical, "critical"],
    ["Generated time", metadata.generated_at ? formatDateTime(metadata.generated_at) : "-"],
  ];

  const pii = result.pii_summary || {};
  const validation = result.validation_summary || {};
  const coverageRows = [
    ["Validation rules", validation.total ? `${validation.passed} passed / ${validation.failed} failed` : "none configured"],
    ["Hypothesis tests", result.hypothesis_tests?.length || "none run"],
    ["Sensitive columns", pii.detected_columns?.length || 0],
    ["Masked columns", pii.masked_columns?.length || 0, pii.unmasked_pii_columns?.length ? "warning" : undefined],
    ["Cleaning recommendations", result.cleaning_recommendations?.length || 0],
    ["HITL decisions pending", result.hitl_summary?.pending ?? "-"],
  ];

  return (
    <div className="report-overview-grid">
      <Panel title="Dataset overview" aside={getSourceName(result)} bodyClassName="flush">
        <KeyValueTable rows={datasetRows} />
      </Panel>
      <Panel title="What this run checked" bodyClassName="flush">
        <KeyValueTable rows={coverageRows} />
      </Panel>
      <ReportCommentsPanel result={result} apiBase={apiBase} userId={userId} />
    </div>
  );
}

function ReportCommentsPanel({ result, apiBase, userId }) {
  const runId = result?.agent_run?.run_id;
  const [comments, setComments] = useState([]);
  const [comment, setComment] = useState("");
  const [column, setColumn] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadComments() {
      if (!apiBase || !runId) {
        setComments([]);
        return;
      }
      try {
        const data = await requestJson(`${apiBase}/profile/reports/${runId}/comments?user_id=${encodeURIComponent(userId)}&limit=100`);
        if (!cancelled) setComments(data || []);
      } catch {
        if (!cancelled) setComments([]);
      }
    }
    loadComments();
    return () => {
      cancelled = true;
    };
  }, [apiBase, runId, userId]);

  async function submitComment(event) {
    event.preventDefault();
    if (!comment.trim() || !apiBase || !runId) return;
    setLoading(true);
    try {
      const saved = await requestJson(`${apiBase}/profile/reports/${runId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: userId,
          author_name: userId,
          comment: comment.trim(),
          column: column.trim() || null,
        }),
      });
      setComments((current) => [saved, ...current]);
      setComment("");
      setColumn("");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Panel title="Report comments" aside={`${comments.length} comment${comments.length === 1 ? "" : "s"}`}>
      <form className="report-comment-form" onSubmit={submitComment}>
        <input
          value={column}
          onChange={(event) => setColumn(event.target.value)}
          placeholder="Optional column"
          aria-label="Optional column"
        />
        <input
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          placeholder="Add a note for this report..."
          aria-label="Report comment"
        />
        <button className="primary-button compact-action" type="submit" disabled={loading || !comment.trim()}>
          {loading ? "Saving..." : "Add comment"}
        </button>
      </form>
      {comments.length ? (
        <div className="report-comment-list">
          {comments.map((item) => (
            <article key={item.id} className="report-comment-item">
              <div>
                <strong>{item.author_name}</strong>
                {item.column ? <Badge>{item.column}</Badge> : null}
                <small>{formatDateTime(item.created_at)}</small>
              </div>
              <p>{item.comment}</p>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState size="flush" description="No comments for this report yet." />
      )}
    </Panel>
  );
}

function ColumnsTab({ columns, findings, findingsByColumn, selectedColumn, selection }) {
  return (
    <div className="report-columns-grid">
      <ColumnSummaryTable
        columns={columns}
        findingsByColumn={findingsByColumn}
        selectedColumn={selectedColumn}
        setSelectedColumnName={selection.setSelectedColumnName}
        filters={selection.filters}
        setFilters={selection.setFilters}
        sort={selection.sort}
        setSort={selection.setSort}
      />
      <ColumnDetailPanel column={selectedColumn} findings={findings} />
    </div>
  );
}

function HitlTab({ records = [], decideHitl }) {
  const [status, setStatus] = useState("all");
  const filteredRecords = useMemo(() => {
    const scoped = status === "all" ? records : records.filter((record) => record.status === status);
    return scoped.slice().sort((left, right) => String(right.reviewed_at || right.id).localeCompare(String(left.reviewed_at || left.id)));
  }, [records, status]);
  const counts = useMemo(() => ({
    pending: records.filter((record) => record.status === "pending").length,
    approved: records.filter((record) => record.status === "approved").length,
    rejected: records.filter((record) => record.status === "rejected").length,
  }), [records]);

  return (
    <Panel
      className="hitl-report-panel"
      title="HITL review"
      aside={`${counts.pending} pending / ${records.length} total`}
      actions={(
        <label className="compact-select">
          <span>Status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>
      )}
    >
      <StatStrip
        items={[
          { label: "Pending", value: counts.pending, tone: counts.pending ? "warning" : "" },
          { label: "Approved", value: counts.approved },
          { label: "Rejected", value: counts.rejected },
        ]}
      />
      {filteredRecords.length ? (
        <DataTable
          className="hitl-report-table"
          minWidth={840}
          caption="Human review decisions for this report"
          columns={[
            { label: "Status", width: "110px" },
            { label: "Type", width: "170px" },
            "Evidence",
            { label: "Column", width: "180px" },
            { label: "Action", width: "180px" },
          ]}
        >
          {filteredRecords.map((record) => {
            const pending = record.status === "pending";
            return (
              <tr key={record.id}>
                <td><Badge tone={hitlTone(record.status)}>{record.status}</Badge></td>
                <td><span className="ui-truncate" title={record.type}>{humanize(record.type)}</span></td>
                <td><span className="ui-truncate" title={record.evidence}>{record.evidence || "-"}</span></td>
                <td>
                  <span className="ui-truncate" title={record.columns?.join(", ") || record.table || record.source}>
                    {record.columns?.length ? record.columns.join(", ") : record.table || record.source || "-"}
                  </span>
                </td>
                <td>
                  {pending ? (
                    <span className="hitl-table-actions">
                      <button className="secondary-button compact-action" type="button" onClick={() => decideHitl?.(record.id, "reject")}>Reject</button>
                      <button className="primary-button compact-action" type="button" onClick={() => decideHitl?.(record.id, "approve")}>Confirm</button>
                    </span>
                  ) : (
                    <span className="ui-muted">{record.reviewer || "reviewed"}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </DataTable>
      ) : (
        <EmptyState size="flush" description="No HITL records for this report." />
      )}
    </Panel>
  );
}

function SavedReportsStrip({ reports, openStoredReport }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const filteredReports = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (!text) return reports.slice(0, 20);
    return reports.filter((report) => {
      const haystack = [
        report.source_name,
        report.source_type,
        report.run_id,
        report.generated_at,
      ].filter(Boolean).join(" ").toLowerCase();
      return haystack.includes(text);
    }).slice(0, 20);
  }, [reports, query]);

  if (!reports?.length) return null;

  function selectReport(report) {
    setQuery(report.source_name || report.run_id || "");
    setOpen(false);
    openStoredReport?.(report.run_id);
  }

  return (
    <section className="report-history-panel">
      <div className="report-history-heading">
        <h3>Saved reports</h3>
        <span>{reports.length} report{reports.length === 1 ? "" : "s"}</span>
      </div>
      <div className="report-combobox">
        <label className="report-combobox-input">
          <Search size={15} />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            placeholder="Search saved reports..."
            aria-label="Search saved reports"
            role="combobox"
            aria-expanded={open}
            aria-controls="saved-report-options"
          />
          <button type="button" onClick={() => setOpen((value) => !value)} aria-label="Toggle report list">
            <ChevronDown size={15} />
          </button>
        </label>
        {open ? (
          <div className="report-combobox-menu" id="saved-report-options" role="listbox">
            {filteredReports.length ? filteredReports.map((report) => (
              <button
                key={report.run_id}
                className="report-combobox-option"
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectReport(report)}
                role="option"
              >
                <span className="report-option-main">
                  <strong title={report.source_name}>{report.source_name || "Unnamed report"}</strong>
                  <small title={report.run_id}>{report.run_id}</small>
                </span>
                <span className="report-option-meta">
                  <b>{Number(report.row_count || 0).toLocaleString("en-US")}</b> rows
                  <i>{report.column_count || 0} cols</i>
                  <i className={Number(report.warning_count || 0) ? "warning" : ""}>{report.warning_count || 0} warnings</i>
                  <i className={Number(report.critical_count || 0) ? "critical" : ""}>{report.critical_count || 0} critical</i>
                </span>
              </button>
            )) : (
              <div className="report-combobox-empty">No reports match this search.</div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function KeyValueTable({ rows }) {
  return (
    <DataTable className="key-value-table" caption="Dataset overview">
      {rows.filter(([, value]) => hasValue(value)).map(([label, value]) => (
        <tr key={label}>
          <th scope="row">{label}</th>
          <td><span className="ui-truncate" title={String(value)}>{value}</span></td>
        </tr>
      ))}
    </DataTable>
  );
}

function filterHitlForResult(records, result) {
  const sourceName = getSourceName(result);
  return (records || []).filter((record) => !sourceName || record.source === sourceName || record.table === sourceName);
}

function hasValue(value) {
  if (value === null || value === undefined || value === "") return false;
  if (Array.isArray(value) && !value.length) return false;
  return !(typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length);
}

function humanize(value = "Review") {
  return String(value).replaceAll("_", " ").replace(/^./, (character) => character.toUpperCase());
}

function statusTone(status) {
  if (status === "completed") return "success";
  if (status === "failed" || status === "cancelled" || status === "canceled") return "critical";
  if (status === "running") return "info";
  return "warning";
}

function hitlTone(status) {
  if (status === "approved") return "success";
  if (status === "rejected") return "critical";
  return "warning";
}
