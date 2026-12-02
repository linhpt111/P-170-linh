/* Profile: the governed profiling flow, its report, and statistical tests,
 * for the table selected in the workspace.
 *
 * The flow and the report are the existing ones; this view only hands them the
 * selected table (exported to CSV, sampled when large) instead of an upload. */

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, FileBarChart2, FlaskConical, ListChecks, RefreshCw } from "lucide-react";
import { ProfilingFlow } from "../profiling/ProfilingFlow.jsx";
import { StatisticalTestsView } from "../profiling/StatisticalTestsView.jsx";
import { ResultsView } from "../results/ResultsView.jsx";
import { datasetAsFile } from "../services/dataApi.js";
import { Spinner } from "../workbench/primitives.jsx";

const PROFILE_ROW_LIMIT = 200_000;
const TABS = [
  { id: "profile", label: "Configure & run", icon: ListChecks },
  { id: "report", label: "Report", icon: FileBarChart2 },
  { id: "tests", label: "Statistical tests", icon: FlaskConical },
];

export function ProfileWorkspace({
  apiBase,
  userId,
  workspaceId,
  dataset,
  tab,
  onTabChange,
  reports,
  governance,
  workspaceReports,
  runTask,
  showToast,
  loading,
  onProfileComplete,
  knowledgeDocs,
  uploadKnowledgeDocs,
  onSaveTestResult,
  onOpenReport,
}) {
  const [preset, setPreset] = useState({ key: null, files: null, sampled: false, error: "" });
  const [preparing, setPreparing] = useState(false);
  // Each tab mounts on first visit and then stays, so its own state survives
  // switching away; a new table (new preset key) is what restarts it.
  const [visited, setVisited] = useState({ [tab]: true });

  const rootRef = useRef(null);

  useEffect(() => {
    setVisited((current) => (current[tab] ? current : { ...current, [tab]: true }));
    // The view scrolls as a whole; each tab starts at its top.
    rootRef.current?.parentElement?.scrollTo({ top: 0 });
  }, [tab]);

  useEffect(() => {
    if (!dataset || tab === "report") return;
    const key = `${dataset.id}:${dataset.updated_at}`;
    if (preset.key === key) return;
    let cancelled = false;
    setPreparing(true);
    const sampled = dataset.row_count > PROFILE_ROW_LIMIT;
    datasetAsFile(apiBase, dataset, { userId, limit: sampled ? PROFILE_ROW_LIMIT : undefined })
      .then((file) => !cancelled && setPreset({ key, files: [file], sampled, error: "" }))
      .catch((problem) => !cancelled && setPreset({ key, files: null, sampled, error: problem.message }))
      .finally(() => !cancelled && setPreparing(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset?.id, dataset?.updated_at, tab, apiBase, userId]);

  const report = reports.displayResult;
  return (
    <div className="wb-profile" ref={rootRef}>
      <div className="wb-profile-tabs" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? "active" : ""}
            onClick={() => onTabChange(item.id)}
          >
            <item.icon size={14} /> {item.label}
            {item.id === "report" && report ? <span className="wb-tab-dot" /> : null}
          </button>
        ))}
        <span className="wb-pane-spacer" />
        {dataset && tab !== "report" ? (
          <span className="wb-profile-source">
            {preparing ? <Spinner size={12} label={`Preparing ${dataset.table_name}`} /> : (
              <>
                Source: <code>{dataset.table_name}</code>
                {preset.sampled ? <em> · first {PROFILE_ROW_LIMIT.toLocaleString()} of {dataset.row_count.toLocaleString()} rows</em> : null}
              </>
            )}
          </span>
        ) : null}
      </div>

      {preset.error && tab !== "report" ? (
        <div className="wb-nb-banner error">
          <AlertCircle size={14} /> Could not prepare {dataset?.table_name}: {preset.error}
          <button type="button" className="wb-link" onClick={() => setPreset({ key: null, files: null, sampled: false, error: "" })}><RefreshCw size={12} /> Retry</button>
        </div>
      ) : null}

      <div className="wb-profile-body">
        {visited.profile ? (
        <div hidden={tab !== "profile"}>
          <ProfilingFlow
            apiBase={apiBase}
            userId={userId}
            workspaceId={workspaceId}
            runTask={runTask}
            showToast={showToast}
            loading={loading}
            onProfileComplete={onProfileComplete}
            knowledgeDocs={knowledgeDocs}
            uploadKnowledgeDocs={uploadKnowledgeDocs}
            lastRunId={report?.agent_run?.run_id || null}
            presetFiles={preset.files}
            presetKey={preset.files ? preset.key : null}
          />
        </div>
        ) : null}
        {visited.tests ? (
        <div hidden={tab !== "tests"}>
          <StatisticalTestsView
            apiBase={apiBase}
            userId={userId}
            runTask={runTask}
            showToast={showToast}
            onSaveResult={onSaveTestResult}
            onOpenProfiling={() => onTabChange("profile")}
            presetFile={preset.files?.[0]}
            presetKey={preset.files ? preset.key : null}
          />
        </div>
        ) : null}
        {tab === "report" ? (
          report ? (
            <ResultsView
              result={report}
              resultSources={reports.resultSources}
              selectedProfileIndex={reports.selectedProfileIndex}
              setSelectedProfileIndex={reports.setSelectedProfileIndex}
              quality={report.quality_summary || {}}
              traceEvents={governance.traceEvents}
              hitlRecords={governance.hitlRecords}
              decideHitl={governance.decideHitl}
              savedReports={workspaceReports}
              openStoredReport={onOpenReport}
              apiBase={apiBase}
              userId={userId}
              onNewItem={() => onTabChange("profile")}
            />
          ) : (
            <div className="wb-profile-empty">
              <FileBarChart2 size={22} />
              <h3>No report open</h3>
              <p>Run a profile of {dataset ? <code>{dataset.table_name}</code> : "a table"}, or open a saved report.</p>
              <button type="button" className="primary-button" onClick={() => onTabChange("profile")}>Configure a profile</button>
              {workspaceReports.length ? (
                <div className="wb-profile-recent">
                  <h4>Saved in this workspace</h4>
                  {workspaceReports.slice(0, 8).map((item) => (
                    <button key={item.run_id} type="button" onClick={() => onOpenReport(item.run_id)}>
                      <FileBarChart2 size={13} />
                      <span>{item.source_name}</span>
                      <small>{new Date(item.created_at).toLocaleString()}</small>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
