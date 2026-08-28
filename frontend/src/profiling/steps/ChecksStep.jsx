/* Everything the run will check, in one step with four tabs.
 *
 * Metrics, rules, tests and PII are separate concerns but one decision: what
 * this run asks of the data. Keeping them on one step with a persistent summary
 * means the analyst never loses track of the whole while editing a part.
 */

import React, { useState } from "react";
import { FlaskConical, Gauge, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { Tabs } from "../../shared/ui.jsx";
import { MetricsPanel } from "../panels/MetricsPanel.jsx";
import { PiiPanel } from "../panels/PiiPanel.jsx";
import { RulesPanel } from "../panels/RulesPanel.jsx";
import { TestsPanel } from "../panels/TestsPanel.jsx";

export function ChecksStep({
  catalog,
  config,
  columns = [],
  piiAssessments = [],
  maskingStrategies,
  eligibility,
  eligibilityLoading = false,
  piiLoading = false,
  piiPreview,
  piiPreviewLoading = false,
  onToggleMetric,
  onToggleSection,
  onSetOption,
  onAddRule,
  onUpdateRule,
  onRemoveRule,
  onSuggestRules,
  suggestingRules = false,
  onAddTest,
  onUpdateTest,
  onRemoveTest,
  onTogglePii,
  onChangeMasking,
  onToggleMaskingEnabled,
  onToggleDetectionEnabled,
  onPreviewMasking,
  onContinue,
}) {
  const [activeTab, setActiveTab] = useState("metrics");
  const sensitiveCount = config.pii_policies.filter((policy) => policy.is_pii).length;

  const tabs = [
    { id: "metrics", label: "Metrics & sections", icon: Gauge, count: config.metrics.length },
    { id: "rules", label: "Quality rules", icon: SlidersHorizontal, count: config.rules.length },
    { id: "tests", label: "Hypothesis tests", icon: FlaskConical, count: config.tests.length },
    { id: "pii", label: "PII & masking", icon: ShieldAlert, count: sensitiveCount },
  ];

  return (
    <div className="checks-step">
      <Tabs items={tabs} activeId={activeTab} onSelect={setActiveTab} ariaLabel="Profiling checks" />

      {activeTab === "metrics" ? (
        <MetricsPanel
          metricGroups={catalog?.metric_groups || []}
          sections={catalog?.sections || []}
          config={config}
          onToggleMetric={onToggleMetric}
          onToggleSection={onToggleSection}
          onSetOption={onSetOption}
        />
      ) : null}

      {activeTab === "rules" ? (
        <RulesPanel
          catalog={catalog?.rules || []}
          rules={config.rules}
          columns={columns}
          onAddRule={onAddRule}
          onUpdateRule={onUpdateRule}
          onRemoveRule={onRemoveRule}
          onSuggest={onSuggestRules}
          suggesting={suggestingRules}
        />
      ) : null}

      {activeTab === "tests" ? (
        <TestsPanel
          eligibility={eligibility}
          tests={config.tests}
          loading={eligibilityLoading}
          onAddTest={onAddTest}
          onUpdateTest={onUpdateTest}
          onRemoveTest={onRemoveTest}
        />
      ) : null}

      {activeTab === "pii" ? (
        <PiiPanel
          assessments={piiAssessments}
          policies={config.pii_policies}
          strategies={maskingStrategies}
          maskingEnabled={config.pii_masking_enabled}
          detectionEnabled={config.pii_detection_enabled}
          loading={piiLoading}
          preview={piiPreview}
          previewLoading={piiPreviewLoading}
          onTogglePii={onTogglePii}
          onChangeMasking={onChangeMasking}
          onToggleMaskingEnabled={onToggleMaskingEnabled}
          onToggleDetectionEnabled={onToggleDetectionEnabled}
          onPreview={onPreviewMasking}
        />
      ) : null}

      {onContinue ? (
        <div className="step-actions">
          <button className="primary-button" type="button" onClick={onContinue}>
            Review the plan
          </button>
        </div>
      ) : null}
    </div>
  );
}
