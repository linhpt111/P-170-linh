/* PII detection and masking, per column.
 *
 * The detector proposes; the analyst decides. Every row shows what was found and
 * how confident the rule was, and both halves of that are editable: a column can
 * be cleared, a clean column can be marked sensitive, and the masking behaviour
 * is chosen per column rather than globally.
 *
 * The preview is the point of the screen. Masking that you cannot see before it
 * runs is a decision made blind, so the panel shows the real before/after for
 * the sample rows the source already returned.
 */

import React, { useMemo, useState } from "react";
import { Eye, EyeOff, ShieldAlert, ShieldCheck, Sparkles } from "lucide-react";
import { Badge, DataTable, EmptyState, InlineStatus, LoadingState, Panel } from "../../shared/ui.jsx";
import { MASKING_LABELS, piiTypeLabel } from "../piiLabels.js";

/* Used until the backend catalog arrives, so the panel is never blank. */
const FALLBACK_STRATEGIES = Object.entries(MASKING_LABELS).map(([id, label]) => ({ id, label }));

export function PiiPanel({
  assessments = [],
  policies = [],
  strategies = FALLBACK_STRATEGIES,
  maskingEnabled = true,
  detectionEnabled = true,
  onTogglePii,
  onChangeMasking,
  onToggleMaskingEnabled,
  onToggleDetectionEnabled,
  onPreview,
  preview,
  previewLoading = false,
  loading = false,
  emptyHint = "Inspect a source to detect sensitive columns.",
}) {
  const [showOriginals, setShowOriginals] = useState(false);
  const policyByColumn = useMemo(
    () => new Map(policies.map((policy) => [policy.column, policy])),
    [policies],
  );

  const rows = useMemo(
    () =>
      assessments.map((assessment) => {
        const policy = policyByColumn.get(assessment.column);
        const isPii = policy ? policy.is_pii : assessment.is_pii;
        const masking = policy?.masking ?? (assessment.is_pii ? assessment.recommended_masking : "none");
        return {
          ...assessment,
          isPii,
          masking: isPii ? masking : "none",
          decidedBy: policy?.decided_by ?? "auto",
        };
      }),
    [assessments, policyByColumn],
  );

  const sensitive = rows.filter((row) => row.isPii);
  const maskedCount = sensitive.filter((row) => row.masking !== "none").length;
  const exposedCount = sensitive.length - maskedCount;

  if (loading) return <Panel title="PII detection and masking"><LoadingState label="Scanning columns for sensitive data..." /></Panel>;

  return (
    <Panel
      title="PII detection and masking"
      description="Detected columns are masked in previews, reports, exports, traces and agent answers. Source data is never modified."
      aside={`${sensitive.length} sensitive / ${rows.length} columns`}
      className="pii-panel"
    >
      <div className="pii-toggles">
        <label className="ui-switch" title="Turn off to skip classification entirely for this run.">
          <input
            type="checkbox"
            checked={detectionEnabled}
            onChange={(event) => onToggleDetectionEnabled?.(event.target.checked)}
          />
          <span>Detect sensitive columns</span>
        </label>
        <label className="ui-switch" title="Turn off to show raw values everywhere. Detection still reports what it found.">
          <input
            type="checkbox"
            checked={maskingEnabled}
            disabled={!detectionEnabled}
            onChange={(event) => onToggleMaskingEnabled?.(event.target.checked)}
          />
          <span>Apply masking to outputs</span>
        </label>
      </div>

      {!detectionEnabled ? (
        <InlineStatus tone="warning">
          Detection is off. Nothing will be classified or masked, and the report will not carry a PII section.
        </InlineStatus>
      ) : null}

      {detectionEnabled && !maskingEnabled ? (
        <InlineStatus tone="critical">
          Masking is off. Sensitive values will appear unmasked in previews, reports and exports.
        </InlineStatus>
      ) : null}

      {detectionEnabled && exposedCount > 0 && maskingEnabled ? (
        <InlineStatus tone="warning">
          {exposedCount} sensitive column(s) are set to <b>Leave unchanged</b> and will show raw values.
        </InlineStatus>
      ) : null}

      {!rows.length ? (
        <EmptyState icon={ShieldCheck} title="No columns inspected yet" description={emptyHint} />
      ) : (
        <DataTable
          columns={["Column", "Type", "Detected as", "Confidence", "Sensitive", "Masking", "Preview"]}
          minWidth="880px"
          className="pii-table"
          caption="Detected sensitive columns and their masking behaviour"
        >
          {rows.map((row) => (
            <tr key={row.column} className={row.isPii ? "is-sensitive" : ""}>
              <td>
                <span className="pii-column-name">
                  {row.isPii ? <ShieldAlert size={13} /> : null}
                  {row.column}
                </span>
              </td>
              <td><span className="type-pill">{row.data_type || "-"}</span></td>
              <td>
                {row.pii_type ? (
                  <Badge tone={row.isPii ? "warning" : "neutral"}>{piiTypeLabel(row.pii_type)}</Badge>
                ) : (
                  <span className="ui-muted">-</span>
                )}
              </td>
              <td className="ui-num">{row.confidence ? `${Math.round(row.confidence * 100)}%` : "-"}</td>
              <td>
                <label className="ui-switch compact" title={row.reason || "Mark this column as sensitive."}>
                  <input
                    type="checkbox"
                    checked={row.isPii}
                    disabled={!detectionEnabled}
                    onChange={(event) => onTogglePii?.(row, event.target.checked)}
                  />
                  <span>{row.decidedBy === "auto" ? "auto" : row.decidedBy}</span>
                </label>
              </td>
              <td>
                <select
                  value={row.masking}
                  disabled={!row.isPii || !detectionEnabled}
                  onChange={(event) => onChangeMasking?.(row, event.target.value)}
                  title="How this column's values are shown everywhere downstream."
                >
                  {strategies.map((strategy) => (
                    <option key={strategy.id} value={strategy.id}>{strategy.label}</option>
                  ))}
                </select>
              </td>
              <td>
                <code className="pii-sample">
                  {row.sample_values?.length ? String(row.sample_values[0]) : "-"}
                </code>
              </td>
            </tr>
          ))}
        </DataTable>
      )}

      {rows.length ? (
        <div className="pii-preview-block">
          <div className="pii-preview-head">
            <div>
              <strong>Masking preview</strong>
              <small>{maskedCount} column(s) will be masked in every output.</small>
            </div>
            <div className="button-row">
              <button
                className="secondary-button"
                type="button"
                onClick={() => setShowOriginals((current) => !current)}
                disabled={!preview?.samples?.length}
              >
                {showOriginals ? <EyeOff size={14} /> : <Eye size={14} />}
                {showOriginals ? "Hide originals" : "Show originals"}
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={onPreview}
                disabled={previewLoading || !sensitive.length}
              >
                <Sparkles size={14} />
                {previewLoading ? "Previewing..." : "Preview masked values"}
              </button>
            </div>
          </div>

          {previewLoading ? <LoadingState label="Applying masking to sample rows..." size="compact" /> : null}

          {!previewLoading && preview?.samples?.length ? (
            <DataTable columns={showOriginals ? ["Column", "Masking", "Original", "Masked"] : ["Column", "Masking", "Masked"]}>
              {preview.samples.map((sample) => (
                <tr key={sample.column}>
                  <td>{sample.column}</td>
                  <td><Badge tone="info">{sample.masking}</Badge></td>
                  {showOriginals ? <td><code className="pii-original">{sample.original}</code></td> : null}
                  <td><code className="pii-sample">{sample.masked}</code></td>
                </tr>
              ))}
            </DataTable>
          ) : null}

          {!previewLoading && preview && !preview.samples?.length ? (
            <InlineStatus tone="info">
              Nothing to preview: no masked column had a sample value in the loaded rows.
            </InlineStatus>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}
