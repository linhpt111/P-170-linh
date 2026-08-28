/* The last screen before anything runs.
 *
 * Everything chosen across the flow is restated in one place, because the point
 * of a review step is that the analyst can catch a wrong choice without walking
 * back through four screens. Problems that would make the run useless — no
 * columns, an incomplete test, unmasked sensitive columns — are called out here
 * rather than discovered in the results.
 */

import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Columns3,
  Database,
  FileText,
  FlaskConical,
  Play,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import { Badge, EmptyState, InlineStatus, Panel } from "../../shared/ui.jsx";

export function ReviewStep({
  sources = [],
  config,
  selectedColumnsFor,
  eligibility,
  running = false,
  progress = null,
  onRun,
  onEditStep,
}) {
  const scoped = sources.map((source) => ({
    ...source,
    selected: selectedColumnsFor(source.name, (source.columns || []).map((column) => column.name)),
  }));
  const totalColumns = scoped.reduce((total, source) => total + source.selected.length, 0);
  const activeRules = config.rules.filter((rule) => rule.enabled !== false);
  const maskedPolicies = config.pii_policies.filter((policy) => policy.is_pii && policy.masking !== "none");
  const exposedPolicies = config.pii_policies.filter((policy) => policy.is_pii && policy.masking === "none");
  const blockers = findBlockers({ scoped, totalColumns, config, eligibility });

  return (
    <div className="review-step">
      <Panel
        title="Review the plan"
        description="Nothing has run yet. Check the scope and the checks, then start the run."
        aside={`${scoped.length} source(s)`}
      >
        <div className="review-grid">
          <ReviewCard
            icon={sources[0]?.kind === "table" ? Database : FileText}
            title="Sources"
            onEdit={() => onEditStep?.("source")}
          >
            {scoped.length ? (
              <ul className="review-list">
                {scoped.map((source) => (
                  <li key={source.name}>
                    <strong>{source.name}</strong>
                    <span>{source.selected.length} of {source.columns?.length || 0} columns</span>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="ui-muted">No source selected.</span>
            )}
          </ReviewCard>

          <ReviewCard icon={Columns3} title="Scope" onEdit={() => onEditStep?.("columns")}>
            <p><b>{totalColumns}</b> column(s) will be profiled.</p>
            <p className="ui-muted">
              {config.metrics.length} metric group(s), {config.sections.length} report section(s).
            </p>
          </ReviewCard>

          <ReviewCard icon={SlidersHorizontal} title="Validation rules" onEdit={() => onEditStep?.("checks")}>
            {activeRules.length ? (
              <ul className="review-list">
                {activeRules.slice(0, 6).map((rule) => (
                  <li key={rule.id}>
                    <strong>{rule.rule_type.replace(/_/g, " ")}</strong>
                    <span>{rule.column || "whole source"}</span>
                  </li>
                ))}
                {activeRules.length > 6 ? <li className="ui-muted">+{activeRules.length - 6} more</li> : null}
              </ul>
            ) : (
              <span className="ui-muted">No rules configured.</span>
            )}
          </ReviewCard>

          <ReviewCard icon={FlaskConical} title="Hypothesis tests" onEdit={() => onEditStep?.("checks")}>
            {config.tests.length ? (
              <ul className="review-list">
                {config.tests.map((test, index) => (
                  <li key={`${test.test_type}-${index}`}>
                    <strong>{test.test_type.replace(/_/g, " ")}</strong>
                    <span>{describeTest(test)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="ui-muted">No tests configured.</span>
            )}
          </ReviewCard>

          <ReviewCard icon={ShieldAlert} title="PII and masking" onEdit={() => onEditStep?.("checks")}>
            {!config.pii_detection_enabled ? (
              <span className="ui-muted">Detection is off for this run.</span>
            ) : config.pii_policies.length ? (
              <>
                <p>
                  <b>{maskedPolicies.length}</b> column(s) masked
                  {exposedPolicies.length ? `, ${exposedPolicies.length} left raw` : ""}.
                </p>
                <div className="review-chips">
                  {maskedPolicies.slice(0, 6).map((policy) => (
                    <Badge key={policy.column} tone="info">{policy.column}: {policy.masking}</Badge>
                  ))}
                </div>
              </>
            ) : (
              <span className="ui-muted">No sensitive column detected or marked.</span>
            )}
          </ReviewCard>
        </div>
      </Panel>

      {blockers.length ? (
        <Panel title="Before you run" className="review-blockers">
          {blockers.map((blocker) => (
            <InlineStatus key={blocker.message} tone={blocker.tone}>
              {blocker.tone === "critical" ? <AlertTriangle size={14} /> : null}
              {blocker.message}
            </InlineStatus>
          ))}
        </Panel>
      ) : (
        <Panel className="review-blockers">
          <InlineStatus tone="success">
            <CheckCircle2 size={14} /> The plan is complete and ready to run.
          </InlineStatus>
        </Panel>
      )}

      {progress ? (
        <Panel title="Running" className="run-progress-panel">
          <div className="db-profile-progress">
            <div className="db-profile-progress-header">
              <strong>{progress.label || "Profiling"}</strong>
              <span>{progress.current}/{progress.total}</span>
            </div>
            <div className="progress-bar">
              <i style={{ width: `${progress.total ? Math.round((progress.current / progress.total) * 100) : 0}%` }} />
            </div>
            {progress.detail ? <p>{progress.detail}</p> : null}
          </div>
        </Panel>
      ) : null}

      <div className="step-actions run-actions">
        <button
          className="primary-button large"
          type="button"
          onClick={onRun}
          disabled={running || blockers.some((blocker) => blocker.tone === "critical")}
        >
          <Play size={16} />
          {running ? "Profiling..." : `Run profiling on ${totalColumns} column(s)`}
        </button>
      </div>
    </div>
  );
}

function ReviewCard({ icon: Icon, title, onEdit, children }) {
  return (
    <article className="review-card">
      <header>
        <span><Icon size={15} /> {title}</span>
        {onEdit ? (
          <button className="link-button" type="button" onClick={onEdit}>Edit</button>
        ) : null}
      </header>
      <div>{children}</div>
    </article>
  );
}

/* Critical blockers disable the run; warnings are stated and the analyst decides. */
function findBlockers({ scoped, totalColumns, config, eligibility }) {
  const blockers = [];

  if (!scoped.length) {
    blockers.push({ tone: "critical", message: "No source selected. Go back to the Source step." });
  } else if (!totalColumns) {
    blockers.push({ tone: "critical", message: "No column selected. Pick at least one on the Columns step." });
  }

  const definitionByType = new Map((eligibility?.tests || []).map((item) => [item.test_type, item]));
  config.tests.forEach((test) => {
    const definition = definitionByType.get(test.test_type.replace(/_/g, "-"));
    if (!definition) return;
    const missing = definition.roles.filter((role) => !test[role.role]);
    if (missing.length) {
      blockers.push({
        tone: "critical",
        message: `${definition.title} is missing ${missing.map((role) => role.label.toLowerCase()).join(" and ")}.`,
      });
    }
  });

  const incompleteRules = config.rules.filter(
    (rule) => rule.enabled !== false && ruleIsIncomplete(rule),
  );
  incompleteRules.forEach((rule) => {
    blockers.push({
      tone: "warning",
      message: `The ${rule.rule_type.replace(/_/g, " ")} rule on ${rule.column || "the source"} has no value set and will be skipped.`,
    });
  });

  const exposed = config.pii_policies.filter((policy) => policy.is_pii && policy.masking === "none");
  if (config.pii_detection_enabled && exposed.length) {
    blockers.push({
      tone: "warning",
      message: `${exposed.length} sensitive column(s) will show raw values: ${exposed.map((policy) => policy.column).join(", ")}.`,
    });
  }
  if (config.pii_detection_enabled && !config.pii_masking_enabled) {
    blockers.push({
      tone: "warning",
      message: "Masking is switched off, so this report will contain raw sensitive values.",
    });
  }

  return blockers;
}

function ruleIsIncomplete(rule) {
  if (rule.rule_type === "accepted_values") return !(rule.params?.values || []).length;
  if (rule.rule_type === "regex") return !rule.params?.pattern;
  if (rule.rule_type === "range") return rule.params?.min == null && rule.params?.max == null;
  return false;
}

function describeTest(test) {
  return [test.x_column, test.y_column, test.value_column, test.group_column]
    .filter(Boolean)
    .join(" / ") || "columns not set";
}
