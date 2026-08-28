/* Column metrics, report sections and the advanced options.
 *
 * Metric groups and sections both come from the backend catalog. Null and
 * distinct counts are always computed — the completeness and uniqueness numbers
 * every other panel reads are derived from them — so those two groups are shown
 * as always on rather than as switches that quietly do nothing.
 */

import React from "react";
import { Panel } from "../../shared/ui.jsx";

const ALWAYS_ON = new Set(["null_analysis", "distinct_analysis"]);

export function MetricsPanel({
  metricGroups = [],
  sections = [],
  config,
  onToggleMetric,
  onToggleSection,
  onSetOption,
}) {
  const options = config?.options || {};

  return (
    <div className="metrics-panel-grid">
      <Panel title="Column metrics" description="What is computed for every profiled column.">
        <div className="metric-group-list">
          {metricGroups.map((group) => {
            const alwaysOn = ALWAYS_ON.has(group.id);
            const checked = alwaysOn || config.metrics.includes(group.id);
            return (
              <label
                key={group.id}
                className={`metric-group ${alwaysOn ? "locked" : ""}`}
                title={alwaysOn ? "Always computed: other metrics are derived from it." : group.metrics.join(", ")}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={alwaysOn}
                  onChange={() => onToggleMetric?.(group.id)}
                />
                <span>
                  <strong>{group.label}</strong>
                  <small>{alwaysOn ? "Always on" : group.metrics.join(", ")}</small>
                </span>
              </label>
            );
          })}
        </div>
      </Panel>

      <Panel title="Report sections" description="Which sections the generated report includes.">
        <div className="metric-group-list">
          {sections.map((section) => (
            <label key={section.id} className="metric-group" title={section.description}>
              <input
                type="checkbox"
                checked={config.sections.includes(section.id)}
                onChange={() => onToggleSection?.(section.id)}
              />
              <span>
                <strong>{section.label}</strong>
                <small>{section.description}</small>
              </span>
            </label>
          ))}
        </div>
      </Panel>

      <Panel title="Advanced options" description="How the metrics are computed.">
        <div className="advanced-options">
          <label className="ui-switch" title="Profile a bounded sample instead of every row. Useful for very large sources.">
            <input
              type="checkbox"
              checked={options.sampling_enabled}
              onChange={(event) => onSetOption?.("sampling_enabled", event.target.checked)}
            />
            <span>Sample large sources</span>
          </label>
          <label className={options.sampling_enabled ? "" : "is-disabled"}>
            Sample size
            <input
              type="number"
              min="100"
              step="500"
              value={options.sample_size}
              disabled={!options.sampling_enabled}
              onChange={(event) => onSetOption?.("sample_size", Number(event.target.value))}
            />
          </label>

          <label title="A column missing more than this share of values is reported as a warning.">
            Null warning threshold
            <div className="threshold-field">
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={options.null_warning_threshold}
                onChange={(event) => onSetOption?.("null_warning_threshold", Number(event.target.value))}
              />
              <b>{Math.round((options.null_warning_threshold ?? 0) * 100)}%</b>
            </div>
          </label>

          <label title="How many frequent values to keep per column.">
            Top values per column
            <input
              type="number"
              min="1"
              max="50"
              value={options.top_values_limit}
              onChange={(event) => onSetOption?.("top_values_limit", Number(event.target.value))}
            />
          </label>

          <label className="ui-switch" title="Compute pairwise correlations between continuous numeric columns.">
            <input
              type="checkbox"
              checked={options.correlation_enabled}
              onChange={(event) => onSetOption?.("correlation_enabled", event.target.checked)}
            />
            <span>Correlation analysis</span>
          </label>

          <label className="ui-switch" title="Detect value patterns such as email, phone, URL and UUID shapes.">
            <input
              type="checkbox"
              checked={options.pattern_detection}
              onChange={(event) => onSetOption?.("pattern_detection", event.target.checked)}
            />
            <span>Pattern detection</span>
          </label>

          <label title="IQR flags values outside 1.5x the interquartile range.">
            Outlier method
            <select
              value={options.outlier_method}
              onChange={(event) => onSetOption?.("outlier_method", event.target.value)}
            >
              <option value="iqr">IQR fence</option>
              <option value="none">Do not detect outliers</option>
            </select>
          </label>
        </div>
      </Panel>
    </div>
  );
}
