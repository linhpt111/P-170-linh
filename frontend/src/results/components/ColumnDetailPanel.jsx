import React from "react";
import { Badge, EmptyState, Panel, SeverityBadge } from "../../shared/ui.jsx";
import { TopValuesChart } from "./TopValuesChart.jsx";
import { formatMaybeNumber, formatPercentValue, getColumnKind, isCategoricalLike } from "../utils/reportMetrics.js";

export function ColumnDetailPanel({ column, findings }) {
  if (!column) {
    return (
      <Panel title="Column detail">
        <EmptyState size="flush" description="Select a column to inspect details." />
      </Panel>
    );
  }

  const columnFindings = findings.filter((item) => item.column === column.name);
  const categorical = isCategoricalLike(column);
  const outlier = column.outlier || column.outliers;
  const numeric = getColumnKind(column).includes("numeric");
  const stats = [
    ["Min", column.min],
    ["Max", column.max],
    ["Average", column.avg],
    ["Stddev", column.stddev],
    ["P25", column.p25],
    ["Median", column.median],
    ["P75", column.p75],
  ].filter(([, value]) => value !== null && value !== undefined && value !== "");

  return (
    <Panel
      title="Column detail"
      aside={column.name}
      actions={<Badge title={column.data_type}>{column.data_type || "-"}</Badge>}
    >
      <div className="column-metric-grid">
        <MiniMetric label="Null ratio" value={formatPercentValue(column.null_ratio)} />
        <MiniMetric label="Distinct ratio" value={formatPercentValue(column.distinct_ratio)} />
        <MiniMetric label="Distinct count" value={formatMaybeNumber(column.distinct_count)} />
        {numeric && outlier ? <MiniMetric label="Outliers" value={formatMaybeNumber(outlier.outlier_count)} /> : null}
      </div>
      {stats.length ? (
        <section className="detail-section">
          <h4>Statistics</h4>
          <div className="detail-kv">
            {stats.map(([label, value]) => (
              <React.Fragment key={label}>
                <span>{label}</span><b>{formatMaybeNumber(value)}</b>
              </React.Fragment>
            ))}
          </div>
        </section>
      ) : null}
      <section className="detail-section">
        <h4>Distribution</h4>
        {categorical ? (
          <TopValuesChart column={column} height={190} />
        ) : (
          <p className="detail-note">
            {getColumnKind(column) === "numeric"
              ? "Histogram bins are not returned by the backend yet."
              : "No distribution visualization is available for this datatype."}
          </p>
        )}
      </section>
      <section className="detail-section">
        <h4>Sample values</h4>
        {(column.sample_values || []).length ? (
          <div className="sample-chip-list">
            {column.sample_values.map((value, index) => <span key={`${value}-${index}`} title={String(value)}>{String(value)}</span>)}
          </div>
        ) : <p className="detail-note">No sample values returned.</p>}
      </section>
      <section className="detail-section">
        <h4>Patterns and PII</h4>
        <PatternList column={column} />
      </section>
      <section className="detail-section">
        <h4>Findings</h4>
        {columnFindings.length ? <FindingsList findings={columnFindings} /> : <p className="detail-note">No findings returned for this column.</p>}
      </section>
    </Panel>
  );
}

/* The same shape as a KpiCard, one step down: label above, figure below, no
 * box. The icons this used to carry said nothing the label did not. */
function MiniMetric({ label, value }) {
  return (
    <div className="mini-metric">
      <span>{label}</span>
      <strong>{value ?? "-"}</strong>
    </div>
  );
}

function PatternList({ column }) {
  const patterns = column.regex_patterns || column.patterns || [];
  const pii = column.pii_detection || column.pii_candidates || [];
  const outlier = column.outlier || column.outliers;
  if (!patterns.length && !pii.length && !outlier) {
    return <p className="detail-note">No pattern, PII, or outlier metadata returned.</p>;
  }
  return (
    <div className="pattern-list">
      {patterns.map((pattern, index) => (
        <span key={`pattern-${index}`}>{pattern.name || pattern.pattern || "pattern"}: {formatConfidence(pattern.confidence)}</span>
      ))}
      {pii.map((item, index) => (
        <span key={`pii-${index}`}>PII {item.pii_type || item.type || "candidate"}: {formatConfidence(item.confidence)}</span>
      ))}
      {outlier ? <span>Outlier: {formatMaybeNumber(outlier.outlier_count)} rows, {formatPercentValue(outlier.outlier_ratio)}</span> : null}
    </div>
  );
}

function FindingsList({ findings }) {
  return (
    <div className="finding-list compact">
      {findings.map((finding, index) => (
        <div className={`finding ${finding.severity}`} key={`${finding.column}-${index}`}>
          <SeverityBadge severity={finding.severity || "info"} />
          <p>{finding.message}</p>
        </div>
      ))}
    </div>
  );
}

function formatConfidence(value) {
  if (value === undefined || value === null) return "confidence n/a";
  return `${(Number(value) * 100).toFixed(0)}%`;
}
