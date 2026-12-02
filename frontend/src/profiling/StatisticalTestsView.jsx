/* Ad-hoc statistical testing on a single file.
 *
 * Tests that belong to a profiling run are configured in the flow and stored
 * with the report. This page is the other case: a quick question about one file,
 * outside any run. It deliberately does not carry a second database connection
 * form — a test against a database table is a profiling run with a test in it,
 * and duplicating the connection flow here would mean two places to keep right.
 *
 * Column choices come from the same eligibility rules the flow uses, so a test
 * offered here is a test that can actually run.
 */

import React, { useEffect, useState } from "react";
import { Database, FileText, FlaskConical, Info, Save, UploadCloud } from "lucide-react";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import {
  Badge,
  EmptyState,
  InlineStatus,
  KpiCard,
  KpiRow,
  LoadingState,
  PageHeader,
  Panel,
} from "../shared/ui.jsx";
import { fileForm, requestJson, testEligibilityForFile } from "../services/api.js";
import { formatNumber } from "../utils/formatters.js";

export function StatisticalTestsView({
  apiBase,
  userId = "anonymous",
  runTask,
  showToast,
  onSaveResult,
  onOpenProfiling,
  presetFile,
  presetKey,
}) {
  const [file, setFile] = useState(null);
  const [eligibility, setEligibility] = useState(null);
  const [inspecting, setInspecting] = useState(false);
  const [selectedTest, setSelectedTest] = useState("pearson-correlation");
  const [assignment, setAssignment] = useState({});
  const [alpha, setAlpha] = useState("0.05");
  const [result, setResult] = useState(null);
  const [previewRows, setPreviewRows] = useState([]);
  const [running, setRunning] = useState(false);

  const definitions = eligibility?.tests || [];
  const definition = definitions.find((item) => item.test_type === selectedTest);
  const runnable = definitions.filter((item) => item.runnable);

  useEffect(() => {
    setAssignment({});
    setResult(null);
  }, [selectedTest]);

  useEffect(() => {
    if (presetFile) inspectFile(presetFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetKey]);

  async function inspectFile(nextFile) {
    setFile(nextFile);
    setEligibility(null);
    setResult(null);
    setPreviewRows([]);
    if (!nextFile) return;

    setInspecting(true);
    await runTask("Inspecting file", async () => {
      const previewForm = fileForm(nextFile, "file");
      previewForm.append("limit", "200");
      previewForm.append("user_id", userId);
      const [eligibilityResult, preview] = await Promise.all([
        testEligibilityForFile(apiBase, nextFile),
        requestJson(`${apiBase}/profile/file/preview`, { method: "POST", body: previewForm }).catch(() => ({ rows: [] })),
      ]);
      setEligibility(eligibilityResult);
      setPreviewRows(preview.rows || []);
      const firstRunnable = eligibilityResult.tests.find((item) => item.runnable);
      if (firstRunnable) setSelectedTest(firstRunnable.test_type);
    }, false).finally(() => setInspecting(false));
  }

  async function run() {
    if (!file || !definition) return;
    const missing = definition.roles.filter((role) => !assignment[role.role]);
    if (missing.length) {
      showToast(`Choose ${missing.map((role) => role.label.toLowerCase()).join(" and ")}.`, "warning");
      return;
    }
    setRunning(true);
    await runTask("Running statistical test", async () => {
      const form = fileForm(file, "file");
      definition.roles.forEach((role) => form.append(role.role, assignment[role.role]));
      form.append("alpha", alpha || "0.05");
      const data = await requestJson(`${apiBase}/analysis/${selectedTest}/file`, { method: "POST", body: form });
      setResult(data);
      showToast(`${definition.title} completed`, "success");
    }).finally(() => setRunning(false));
  }

  return (
    <section className="statistical-tests-page">
      <PageHeader
        eyebrow="Analyze"
        title="Statistical tests"
        description="A quick test on one file. Tests that belong to a profiling run are configured in the flow and saved with the report."
        actions={
          onOpenProfiling ? (
            <button className="secondary-button" type="button" onClick={onOpenProfiling}>
              <Database size={15} /> Test a database table
            </button>
          ) : null
        }
      />

      <Panel title="Choose a file" description="CSV only. Columns are checked against each test before it is offered.">
        <label className="dropzone compact">
          <UploadCloud size={24} />
          <strong>{file ? file.name : "Choose a CSV file"}</strong>
          <span>{file ? "Click to choose a different file." : "The file is read for this test only."}</span>
          <input
            type="file"
            accept=".csv"
            onChange={(event) => {
              inspectFile(event.target.files?.[0] || null);
              event.target.value = "";
            }}
          />
        </label>
        {inspecting ? <LoadingState label="Checking which tests this file supports..." size="compact" /> : null}
      </Panel>

      {!file ? (
        <Panel>
          <EmptyState
            icon={FileText}
            title="No file chosen"
            description="Choose a CSV file to see which statistical tests its columns support."
          />
        </Panel>
      ) : null}

      {eligibility ? (
        <>
          <Panel title="Test" aside={`${runnable.length} of ${definitions.length} available`}>
            <div className="test-grid">
              {definitions.map((item) => (
                <button
                  className={`test-card ${selectedTest === item.test_type ? "selected" : ""} ${item.runnable ? "" : "disabled"}`}
                  key={item.test_type}
                  type="button"
                  disabled={!item.runnable}
                  title={item.reason}
                  onClick={() => setSelectedTest(item.test_type)}
                >
                  <FlaskConical size={18} />
                  <strong>{item.title}</strong>
                  <span>{item.runnable ? item.roles.map((role) => role.requirement).join(", ") : item.reason}</span>
                </button>
              ))}
            </div>
          </Panel>

          {definition?.runnable ? (
            <Panel title="Column mapping" aside={definition.title}>
              <div className="test-mapping">
                {definition.roles.map((role) => (
                  <label key={role.role}>
                    {role.label}
                    <select
                      value={assignment[role.role] || ""}
                      onChange={(event) =>
                        setAssignment((current) => ({ ...current, [role.role]: event.target.value }))
                      }
                    >
                      <option value="">Choose a column</option>
                      {role.columns.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                    <small>{role.requirement} · {role.columns.length} eligible</small>
                  </label>
                ))}
                <label>
                  Alpha
                  <input
                    type="number"
                    step="0.01"
                    min="0.001"
                    max="0.5"
                    value={alpha}
                    onChange={(event) => setAlpha(event.target.value)}
                  />
                  <small>Significance threshold</small>
                </label>
              </div>
              <div className="step-actions">
                <button className="primary-button" type="button" onClick={run} disabled={running}>
                  {running ? "Running..." : `Run ${definition.title}`}
                </button>
              </div>
            </Panel>
          ) : (
            <Panel>
              <InlineStatus tone="warning">
                <Info size={14} /> {definition?.reason || "This test cannot run on this file."}
              </InlineStatus>
            </Panel>
          )}
        </>
      ) : null}

      {result ? (
        <TestResult
          result={result}
          previewRows={previewRows}
          onSave={() => onSaveResult?.(result)}
        />
      ) : null}
    </section>
  );
}

function TestResult({ result, previewRows, onSave }) {
  const [x, y] = result.columns || [];
  const scatterData =
    x && y
      ? previewRows
          .map((row) => ({ x: Number(row[x]), y: Number(row[y]) }))
          .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
          .slice(0, 300)
      : [];

  return (
    <Panel
      title="Result"
      aside={result.test_type.replace(/[-_]/g, " ")}
      actions={
        onSave ? (
          <button className="secondary-button" type="button" onClick={onSave}>
            <Save size={14} /> Save to a folder
          </button>
        ) : null
      }
    >
      <KpiRow aria-label="Test result">
        <KpiCard label="Statistic" value={formatNumber(result.statistic)} />
        <KpiCard label="p-value" value={result.p_value == null ? "-" : result.p_value < 0.0001 ? "< 0.0001" : formatNumber(result.p_value)} />
        <KpiCard label="Sample size" value={result.sample_size} />
        <KpiCard
          label="Significant"
          value={result.significant ? "yes" : "no"}
          tone={result.significant ? "warn" : ""}
        />
      </KpiRow>

      <p className="test-interpretation">{result.interpretation}</p>

      {Object.keys(result.groups || {}).length ? (
        <div className="test-groups">
          {Object.entries(result.groups).map(([group, size]) => (
            <Badge key={group} tone="neutral">{group}: {size}</Badge>
          ))}
        </div>
      ) : null}

      {scatterData.length > 2 ? (
        <div className="chart-frame">
          <ResponsiveContainer width="100%" height={260}>
            <ScatterChart margin={{ top: 8, right: 16, bottom: 24, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" dataKey="x" name={x} tick={{ fontSize: 11 }} />
              <YAxis type="number" dataKey="y" name={y} tick={{ fontSize: 11 }} />
              <Tooltip cursor={{ strokeDasharray: "3 3" }} />
              <Scatter data={scatterData} fill="var(--fd-accent, #3a7bd5)" />
            </ScatterChart>
          </ResponsiveContainer>
          <small className="helper-text">
            {x} against {y}, from the first {scatterData.length} preview rows.
          </small>
        </div>
      ) : null}
    </Panel>
  );
}
