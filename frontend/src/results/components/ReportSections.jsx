/* Report sections for the capabilities added around profiling.
 *
 * Each is a plain reader of what the run already produced. Nothing here derives
 * or recomputes: a report is a record of one run, and a section that quietly
 * recalculated would stop matching the decisions that were reviewed.
 */

import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FlaskConical,
  Lightbulb,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import {
  Badge,
  DataTable,
  EmptyState,
  InlineStatus,
  KpiCard,
  KpiRow,
  Panel,
} from "../../shared/ui.jsx";
import { piiTypeLabel } from "../../profiling/piiLabels.js";

/* ---- PII and masking ---------------------------------------------------- */

export function PiiReportSection({ result }) {
  const summary = result.pii_summary || {};
  const policies = summary.policies || [];

  if (!policies.length && !summary.detected_columns?.length) {
    return (
      <Panel title="PII and masking">
        <EmptyState
          icon={ShieldCheck}
          title="No sensitive columns"
          description={
            summary.masking_enabled === false
              ? "PII detection was switched off for this run."
              : "No column matched a PII rule and none was marked by a reviewer."
          }
        />
      </Panel>
    );
  }

  const exposed = summary.unmasked_pii_columns || [];

  return (
    <div className="report-section-stack">
      <KpiRow aria-label="PII summary">
        <KpiCard label="Sensitive columns" value={summary.detected_columns?.length || 0} icon={ShieldAlert} />
        <KpiCard label="Masked" value={summary.masked_columns?.length || 0} icon={ShieldCheck} />
        <KpiCard label="Left raw" value={exposed.length} tone={exposed.length ? "bad" : ""} icon={Eye} />
        <KpiCard label="Values masked" value={summary.masked_value_count || 0} />
      </KpiRow>

      {exposed.length ? (
        <InlineStatus tone="critical">
          <AlertTriangle size={14} />
          {exposed.length} sensitive column(s) are shown unmasked: {exposed.join(", ")}. Review the
          decision in the HITL tab.
        </InlineStatus>
      ) : (
        <InlineStatus tone="success">
          <CheckCircle2 size={14} /> Every detected sensitive column is masked in this report, its
          export, and the Agent's answers.
        </InlineStatus>
      )}

      <Panel title="Column classification" aside={`${policies.length} policy decision(s)`}>
        <DataTable columns={["Column", "Classified as", "Confidence", "Masking", "Decided by", "Reason"]} minWidth="820px">
          {policies.map((policy) => (
            <tr key={policy.column}>
              <td><span className="column-name">{policy.column}</span></td>
              <td>
                <Badge tone={policy.is_pii ? "warning" : "neutral"}>
                  {policy.is_pii ? piiTypeLabel(policy.pii_type) : "not sensitive"}
                </Badge>
              </td>
              <td className="ui-num">{policy.confidence ? `${Math.round(policy.confidence * 100)}%` : "-"}</td>
              <td>
                <Badge tone={policy.masking === "none" ? "critical" : "info"}>{policy.masking}</Badge>
              </td>
              <td>{policy.decided_by}</td>
              <td className="ui-muted">{policy.reason || "-"}</td>
            </tr>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}

/* ---- Validation --------------------------------------------------------- */

export function ValidationReportSection({ result }) {
  const validations = result.validations || [];
  const summary = result.validation_summary || {};

  if (!validations.length) {
    return (
      <Panel title="Validation results">
        <EmptyState
          icon={ShieldCheck}
          title="No rules were configured"
          description="Add data quality rules on the Checks step to assert what this source must satisfy."
        />
      </Panel>
    );
  }

  return (
    <div className="report-section-stack">
      <KpiRow aria-label="Validation summary">
        <KpiCard label="Passed" value={summary.passed || 0} tone={summary.passed ? "good" : ""} />
        <KpiCard label="Failed" value={summary.failed || 0} tone={summary.failed ? "bad" : ""} />
        <KpiCard label="Skipped" value={summary.skipped || 0} />
        <KpiCard label="Errored" value={summary.errored || 0} tone={summary.errored ? "warn" : ""} />
      </KpiRow>

      <Panel title="Rule outcomes" aside={`${validations.length} rule(s)`}>
        <DataTable columns={["Status", "Rule", "Column", "Expected", "Observed", "Detail"]} minWidth="880px">
          {validations.map((item, index) => (
            <tr key={`${item.rule_id}-${index}`} className={item.status === "failed" ? "is-failed" : ""}>
              <td><StatusBadge status={item.status} /></td>
              <td><strong>{item.rule_type.replace(/_/g, " ")}</strong></td>
              <td>{item.column || <span className="ui-muted">whole source</span>}</td>
              <td className="ui-muted">{item.expected || "-"}</td>
              <td>{item.observed || "-"}</td>
              <td className="ui-muted">{item.message}</td>
            </tr>
          ))}
        </DataTable>
      </Panel>
    </div>
  );
}

/* ---- Hypothesis tests ---------------------------------------------------- */

export function TestsReportSection({ result }) {
  const tests = result.hypothesis_tests || [];

  if (!tests.length) {
    return (
      <Panel title="Hypothesis tests">
        <EmptyState
          icon={FlaskConical}
          title="No tests were run"
          description="Configure statistical tests on the Checks step to run them with the profile."
        />
      </Panel>
    );
  }

  return (
    <Panel title="Hypothesis tests" aside={`${tests.length} test(s)`}>
      <div className="test-result-list">
        {tests.map((test, index) => (
          <article className={`test-result ${test.significant ? "significant" : ""}`} key={`${test.test_type}-${index}`}>
            <header>
              <strong>{test.test_type.replace(/_/g, " ")}</strong>
              <Badge tone={test.significant ? "warning" : "neutral"}>
                {test.significant ? "significant" : "not significant"}
              </Badge>
            </header>
            <dl className="test-result-metrics">
              <div><dt>Columns</dt><dd>{test.columns?.join(", ") || "-"}</dd></div>
              <div><dt>Statistic</dt><dd>{formatNumber(test.statistic)}</dd></div>
              <div><dt>p-value</dt><dd>{formatPValue(test.p_value)}</dd></div>
              <div><dt>Alpha</dt><dd>{test.alpha}</dd></div>
              <div><dt>Sample</dt><dd>{test.sample_size}</dd></div>
              {test.effect_size != null ? (
                <div><dt>Effect size</dt><dd>{formatNumber(test.effect_size)}</dd></div>
              ) : null}
            </dl>
            <p>{test.interpretation}</p>
            {Object.keys(test.groups || {}).length ? (
              <div className="test-groups">
                {Object.entries(test.groups).map(([group, size]) => (
                  <Badge key={group} tone="neutral">{group}: {size}</Badge>
                ))}
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </Panel>
  );
}

/* ---- Cleaning recommendations -------------------------------------------- */

export function CleaningReportSection({ result }) {
  const recommendations = result.cleaning_recommendations || [];

  if (!recommendations.length) {
    return (
      <Panel title="Cleaning recommendations">
        <EmptyState
          icon={Wrench}
          title="Nothing to recommend"
          description="No column showed a problem this run could suggest a fix for."
        />
      </Panel>
    );
  }

  return (
    <Panel
      title="Cleaning recommendations"
      description="Suggestions only. The platform never modifies your source data."
      aside={`${recommendations.length} suggestion(s)`}
    >
      <div className="cleaning-list">
        {recommendations.map((item) => (
          <article className={`cleaning-item ${item.severity}`} key={item.id}>
            <header>
              <Badge tone={item.severity === "critical" ? "critical" : item.severity}>{item.severity}</Badge>
              {item.column ? <span className="column-name">{item.column}</span> : <span className="ui-muted">whole source</span>}
            </header>
            <p className="cleaning-issue">{item.issue}</p>
            <p className="cleaning-action"><Sparkles size={13} /> {item.action}</p>
            {item.rationale ? <p className="ui-muted">{item.rationale}</p> : null}
            {item.sql_hint ? (
              <details>
                <summary>Investigate with SQL</summary>
                <pre><code>{item.sql_hint}</code></pre>
              </details>
            ) : null}
          </article>
        ))}
      </div>
    </Panel>
  );
}

/* ---- Agent insights ------------------------------------------------------ */

export function InsightsReportSection({ result }) {
  const insights = result.agent_insights || [];
  const status = result.agent_status;

  return (
    <div className="report-section-stack">
      {status ? (
        <Panel title="How this report was produced" aside={status.status}>
          <p>{status.safe_summary}</p>
          <ol className="workflow-steps">
            {(status.steps || []).map((stepName) => (
              <li key={stepName}>{stepName.replace(/_/g, " ")}</li>
            ))}
          </ol>
        </Panel>
      ) : null}

      <Panel title="Insights" aside={`${insights.length} observation(s)`}>
        {insights.length ? (
          <div className="insight-list">
            {insights.map((insight) => (
              <article className="insight" key={insight.title}>
                <header><Lightbulb size={14} /> <strong>{insight.title}</strong></header>
                <p>{insight.detail}</p>
                {insight.columns?.length ? (
                  <div className="insight-columns">
                    {insight.columns.map((column) => (
                      <Badge key={column} tone="neutral">{column}</Badge>
                    ))}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <EmptyState icon={Lightbulb} size="compact" title="No insights stored for this report" />
        )}
      </Panel>
    </div>
  );
}

/* ---- helpers -------------------------------------------------------------- */

function StatusBadge({ status }) {
  const tone = { passed: "success", failed: "critical", skipped: "neutral", error: "warning" }[status] || "neutral";
  return <Badge tone={tone}>{status}</Badge>;
}

function formatNumber(value) {
  if (value === null || value === undefined) return "-";
  return Number(value).toFixed(4);
}

function formatPValue(value) {
  if (value === null || value === undefined) return "-";
  if (value < 0.0001) return "< 0.0001";
  return Number(value).toFixed(4);
}
