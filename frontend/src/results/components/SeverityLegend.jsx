import React from "react";
import { HelpCircle } from "lucide-react";

export const ISSUE_EXPLANATION = {
  ok: "OK: no finding was generated for the column.",
  info: "Info: observation that may be useful but does not necessarily indicate a quality problem.",
  warning: "Warning: a possible data quality, PII, identifier, missing-data, or outlier issue that should be reviewed.",
  critical: "Critical: a severe validation or declared-schema/key failure requiring action.",
};

/* A key, not a set of controls - so it reads as a row of dotted labels rather
 * than four more pills competing with the badges in the table below it. */
export function SeverityLegend() {
  return (
    <div className="issue-legend" aria-label="Issue severity legend">
      {Object.entries(ISSUE_EXPLANATION).map(([tone, tooltip]) => (
        <span className={`issue-legend-item ${tone}`} key={tone}>
          {tone}
          <span className="lookup-tooltip" data-tooltip={tooltip} aria-label={tooltip} tabIndex={0}>
            <HelpCircle size={12} />
          </span>
        </span>
      ))}
    </div>
  );
}
