/* The profiling flow: Source -> Columns -> Checks -> Review -> Run.
 *
 * One flow, two source types. Uploading a folder and pointing at a database
 * converge after the Source step into the same inspected-sources shape, so
 * columns, rules, tests, PII and the review read from one place and the analyst
 * learns the flow once.
 *
 * This component owns the flow's own state — inspection results, the catalog,
 * eligibility, PII assessments — so the shell does not have to carry it.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Bot, Database, FileText } from "lucide-react";
import { DataSourcesView } from "../data-sources/DataSourcesView.jsx";
import { PageHeader } from "../shared/ui.jsx";
import { AgentConfigBar } from "./AgentConfigBar.jsx";
import { ChecksStep } from "./steps/ChecksStep.jsx";
import { ColumnsStep } from "./steps/ColumnsStep.jsx";
import { ReviewStep } from "./steps/ReviewStep.jsx";
import { useProfilingConfig } from "./useProfilingConfig.js";
import {
  connectionCapabilities,
  databaseConnectionFromForm,
  deleteConnection,
  detectDatabasePii,
  detectFilePii,
  draftProfilingConfig,
  fetchProfilingCatalog,
  fileForm,
  listConnections,
  listSavedConnectionTables,
  postJson,
  previewMasking,
  requestJson,
  runDatabaseProfiling,
  runFileProfiling,
  saveConnection,
  suggestRulesForReport,
  testEligibilityForColumns,
  testEligibilityForDatabase,
  testEligibilityForFile,
  testSavedConnection,
} from "../services/api.js";

const STEPS = [
  { id: "source", number: 1, label: "Source" },
  { id: "columns", number: 2, label: "Columns" },
  { id: "checks", number: 3, label: "Checks" },
  { id: "review", number: 4, label: "Review & run" },
];

const DEFAULT_DB_VALUES = {
  type: "",
  host: "",
  port: "",
  database: "",
  username: "",
  password: "",
  authType: "username_password",
  accessToken: "",
  awsRegion: "",
  sslMode: "",
  driver: "",
  connectorId: "",
};

export function ProfilingFlow({
  apiBase,
  userId,
  workspaceId,
  runTask,
  showToast,
  loading,
  onProfileComplete,
  knowledgeDocs = [],
  uploadKnowledgeDocs,
  lastRunId,
  presetFiles,
  presetKey,
}) {
  const [step, setStep] = useState("source");
  const [flowMode, setFlowMode] = useState("upload");
  const [files, setFiles] = useState([]);

  const [dbValues, setDbValues] = useState(DEFAULT_DB_VALUES);
  const [dbStatus, setDbStatus] = useState("");
  const [testingConnection, setTestingConnection] = useState(false);
  const [selectedSource, setSelectedSource] = useState("azure_sql");
  const [tables, setTables] = useState([]);
  const [selectedTable, setSelectedTable] = useState({ schema_name: "", table_name: "" });
  const [selectedTables, setSelectedTables] = useState([]);
  const [dbInputMode, setDbInputMode] = useState("table");
  const [dbQuery, setDbQuery] = useState("");

  const [connections, setConnections] = useState([]);
  const [canStoreSecrets, setCanStoreSecrets] = useState(false);
  const [connectionBusyId, setConnectionBusyId] = useState(null);
  const [activeConnectionId, setActiveConnectionId] = useState(null);
  const [activeConnectionPassword, setActiveConnectionPassword] = useState(null);

  const [sources, setSources] = useState([]);
  const [activeSourceIndex, setActiveSourceIndex] = useState(0);
  const [catalog, setCatalog] = useState(null);
  const [piiPreview, setPiiPreview] = useState(null);
  const [piiPreviewLoading, setPiiPreviewLoading] = useState(false);
  const [suggestingRules, setSuggestingRules] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [agentDraft, setAgentDraft] = useState(null);
  const [agentBusy, setAgentBusy] = useState(false);

  const profiling = useProfilingConfig();
  const { config } = profiling;

  const activeSource = sources[activeSourceIndex] || null;
  const activeColumns = activeSource?.columns || [];
  const piiAssessments = activeSource?.pii || [];
  const eligibility = activeSource?.eligibility || null;

  const piiByColumn = useMemo(
    () => Object.fromEntries(piiAssessments.map((item) => [item.column, item])),
    [piiAssessments],
  );

  /* ---- catalogs and saved connections ---------------------------------- */

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [catalogData, capabilities, savedConnections] = await Promise.all([
          fetchProfilingCatalog(apiBase),
          connectionCapabilities(apiBase).catch(() => ({ can_store_secrets: false })),
          listConnections(apiBase, userId).catch(() => []),
        ]);
        if (cancelled) return;
        setCatalog(catalogData);
        setCanStoreSecrets(Boolean(capabilities?.can_store_secrets));
        setConnections(savedConnections || []);
      } catch {
        // Catalogs are best-effort while the backend is starting.
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [apiBase, userId]);

  const reloadConnections = useCallback(async () => {
    try {
      setConnections((await listConnections(apiBase, userId)) || []);
    } catch {
      // Non-fatal: the manual form still works.
    }
  }, [apiBase, userId]);

  /* ---- PII policy seeding ---------------------------------------------- */

  /* Detections become the starting policy set so the analyst edits a real
   * proposal instead of an empty list. Their own decisions are kept. */
  const seedPolicies = useCallback(
    (assessments) => {
      profiling.setPiiPolicies(
        (() => {
          const existing = new Map(config.pii_policies.map((policy) => [policy.column, policy]));
          const seeded = assessments
            .filter((item) => item.is_pii)
            .map((item) =>
              existing.get(item.column) || {
                column: item.column,
                is_pii: true,
                pii_type: item.pii_type,
                confidence: item.confidence,
                masking: item.recommended_masking,
                decided_by: "auto",
                reason: item.reason,
              },
            );
          const userMarked = config.pii_policies.filter(
            (policy) => policy.decided_by === "user" && !seeded.some((item) => item.column === policy.column),
          );
          return [...seeded, ...userMarked];
        })(),
      );
    },
    [config.pii_policies, profiling],
  );

  /* A table chosen in the workspace arrives as a ready-made file: skip the
     Source step and inspect it straight away. Source stays one click back for
     profiling a database by pushdown instead. */
  useEffect(() => {
    if (!presetFiles?.length) return;
    setFlowMode("upload");
    setFiles(presetFiles);
    inspectFiles(presetFiles);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetKey]);

  /* ---- inspection ------------------------------------------------------- */

  /* `list` is passed when a workspace table arrives as a preset; from the
     Source step's button it is the click event, so only arrays count. */
  async function inspectFiles(list) {
    const selected = Array.from(Array.isArray(list) ? list : files || []);
    if (!selected.length) {
      showToast("Select at least one file first.", "warning");
      return;
    }
    setInspecting(true);
    await runTask("Inspecting sources", async () => {
      const inspected = [];
      for (const file of selected) {
        if (file.name.toLowerCase().endsWith(".xlsx")) {
          inspected.push(...(await inspectWorkbook(file)));
        } else {
          inspected.push(await inspectCsv(file));
        }
      }
      applyInspection(inspected);
      showToast(`Inspected ${inspected.length} source(s)`, "success");
    }).finally(() => setInspecting(false));
  }

  async function inspectCsv(file) {
    const schemaForm = fileForm(file, "file");
    schemaForm.append("user_id", userId);
    const previewForm = fileForm(file, "file");
    previewForm.append("limit", "50");
    previewForm.append("user_id", userId);

    const [schema, preview] = await Promise.all([
      requestJson(`${apiBase}/profile/file/schema`, { method: "POST", body: schemaForm }),
      requestJson(`${apiBase}/profile/file/preview`, { method: "POST", body: previewForm }),
    ]);
    const [pii, eligibilityResult] = await Promise.all([
      detectFilePii(apiBase, file).catch(() => ({ columns: [] })),
      testEligibilityForFile(apiBase, file).catch(() => null),
    ]);

    return {
      name: schema.source_name || file.name,
      kind: "file",
      file,
      columns: schema.columns || [],
      rowCount: schema.row_count,
      previewRows: preview.rows || [],
      pii: pii.columns || [],
      eligibility: eligibilityResult,
    };
  }

  /* A workbook is profiled once to enumerate its sheets; each sheet then carries
   * its own columns, detections and eligibility, derived from that one pass. */
  async function inspectWorkbook(file) {
    const form = fileForm(file, "file");
    form.append("user_id", userId);
    form.append("workspace_id", workspaceId);
    const collection = await requestJson(`${apiBase}/profile/excel`, { method: "POST", body: form });

    const sheets = [];
    for (const source of collection.sources || []) {
      const columns = (source.columns || []).map((column) => ({
        name: column.name,
        data_type: column.data_type,
      }));
      const distinctCounts = Object.fromEntries(
        (source.columns || []).map((column) => [column.name, column.distinct_count]),
      );
      const eligibilityResult = await testEligibilityForColumns(apiBase, {
        sourceName: source.source?.name,
        columns,
        distinctCounts,
      }).catch(() => null);

      sheets.push({
        name: source.source?.name || file.name,
        kind: "excel_sheet",
        file,
        columns,
        rowCount: source.dataset_summary?.row_count,
        previewRows: [],
        pii: (source.columns || [])
          .filter((column) => column.pii_detection?.length)
          .map((column) => ({
            column: column.name,
            data_type: column.data_type,
            is_pii: true,
            pii_type: column.pii_detection[0].pii_type,
            confidence: column.pii_detection[0].confidence,
            recommended_masking: "partial",
            sample_values: column.sample_values,
            reason: column.pii_detection[0].reason,
          })),
        eligibility: eligibilityResult,
      });
    }
    return sheets;
  }

  async function inspectDatabaseTables() {
    const targets = selectedTables.length ? selectedTables : selectedTable.table_name ? [selectedTable] : [];
    if (!targets.length) {
      showToast("Select at least one table first.", "warning");
      return;
    }
    const connection = currentConnection();
    setInspecting(true);
    await runTask("Inspecting sources", async () => {
      const inspected = [];
      for (const target of targets) {
        const payload = { connection, schema_name: target.schema_name || null, table_name: target.table_name };
        const [schema, preview] = await Promise.all([
          postJson(`${apiBase}/profile/database/schema`, payload),
          postJson(`${apiBase}/profile/database/preview`, { ...payload, limit: 50 }),
        ]);
        const [pii, eligibilityResult] = await Promise.all([
          detectDatabasePii(apiBase, {
            connection,
            schemaName: target.schema_name,
            tableName: target.table_name,
          }).catch(() => ({ columns: [] })),
          testEligibilityForDatabase(apiBase, {
            connection,
            schemaName: target.schema_name,
            tableName: target.table_name,
          }).catch(() => null),
        ]);

        inspected.push({
          name: schema.source_name || `${target.schema_name}.${target.table_name}`,
          kind: "table",
          schemaName: target.schema_name,
          tableName: target.table_name,
          columns: schema.columns || [],
          rowCount: schema.row_count,
          previewRows: preview.rows || [],
          pii: pii.columns || [],
          eligibility: eligibilityResult,
        });
      }
      applyInspection(inspected);
      showToast(`Inspected ${inspected.length} table(s)`, "success");
    }).finally(() => setInspecting(false));
  }

  async function inspectQuery() {
    if (!dbQuery.trim()) {
      showToast("Write a SELECT query first.", "warning");
      return;
    }
    const connection = currentConnection();
    setInspecting(true);
    await runTask("Inspecting sources", async () => {
      const preview = await postJson(`${apiBase}/profile/database/query/preview`, {
        connection,
        query: dbQuery,
        limit: 50,
      });
      const columns = preview.columns || [];
      const eligibilityResult = await testEligibilityForColumns(apiBase, {
        sourceName: "SQL query",
        columns,
        distinctCounts: distinctCountsFromRows(columns, preview.rows || []),
      }).catch(() => null);

      applyInspection([
        {
          name: "SQL query",
          kind: "query",
          query: dbQuery,
          columns,
          rowCount: preview.row_count,
          previewRows: preview.rows || [],
          pii: assessRowsClientSide(columns, preview.rows || []),
          eligibility: eligibilityResult,
        },
      ]);
      showToast(`Query returned ${preview.row_count} preview row(s)`, "success");
    }).finally(() => setInspecting(false));
  }

  function applyInspection(inspected) {
    setSources(inspected);
    setActiveSourceIndex(0);
    profiling.setColumnsBySource(
      Object.fromEntries(
        inspected.map((source) => [source.name, (source.columns || []).map((column) => column.name)]),
      ),
    );
    const allAssessments = inspected.flatMap((source) => source.pii || []);
    seedPolicies(dedupeByColumn(allAssessments));
    setPiiPreview(null);
    setStep("columns");
  }

  /* ---- connections ------------------------------------------------------ */

  function currentConnection() {
    return databaseConnectionFromForm(
      activeConnectionId && activeConnectionPassword
        ? { ...dbValues, password: activeConnectionPassword }
        : dbValues,
    );
  }

  async function testConnection() {
    setTestingConnection(true);
    setDbStatus("");
    try {
      const status = await postJson(`${apiBase}/profile/database/test`, databaseConnectionFromForm(dbValues));
      setDbStatus(`Connection OK: ${status.database_type} / ${status.database || "default database"}`);
      setActiveConnectionId(null);
    } catch (error) {
      setDbStatus(`Connection failed: ${error.message}`);
    } finally {
      setTestingConnection(false);
    }
  }

  async function handleSaveConnection({ name, savePassword }) {
    await runTask("Saving connection", async () => {
      await saveConnection(apiBase, {
        name,
        connectorId: dbValues.connectorId,
        connection: databaseConnectionFromForm(dbValues),
        savePassword,
        userId,
      });
      await reloadConnections();
      showToast(`Saved connection "${name}"`, "success");
    }, false);
  }

  async function useSavedConnection(connection, password) {
    setConnectionBusyId(connection.id);
    await runTask("Connecting", async () => {
      const result = await listSavedConnectionTables(apiBase, connection.id, { userId, password });
      setDbValues({
        type: connection.type,
        host: connection.host,
        port: String(connection.port),
        database: connection.database,
        username: connection.username || "",
        password: password || "",
        authType: connection.auth_type,
        accessToken: "",
        awsRegion: connection.aws_region || "",
        sslMode: connection.ssl_mode || "",
        driver: connection.driver || "",
        connectorId: connection.connector_id || "",
      });
      if (connection.connector_id) setSelectedSource(connection.connector_id);
      setActiveConnectionId(connection.id);
      setActiveConnectionPassword(password || null);
      setDbStatus(`Connection OK: ${connection.type} / ${connection.database || "default database"}`);
      setTables(result.tables || []);
      setSelectedTables([]);
      setDbInputMode("table");
      showToast(`Loaded ${result.tables?.length || 0} table(s) from ${connection.name}`, "success");
    }, false).finally(() => setConnectionBusyId(null));
  }

  async function testSaved(connection, password) {
    setConnectionBusyId(connection.id);
    await runTask("Testing connection", async () => {
      const status = await testSavedConnection(apiBase, connection.id, { userId, password });
      showToast(`${connection.name}: ${status.database_type} reachable`, "success");
      await reloadConnections();
    }, false).finally(() => setConnectionBusyId(null));
  }

  async function removeConnection(connection) {
    await runTask("Deleting connection", async () => {
      await deleteConnection(apiBase, connection.id, userId);
      await reloadConnections();
      showToast(`Deleted "${connection.name}"`, "success");
    }, false);
  }

  async function listDbTables() {
    await runTask("Listing tables", async () => {
      const result = await postJson(`${apiBase}/profile/database/tables`, currentConnection());
      setTables(result.tables || []);
      setSelectedTables([]);
      showToast(`Found ${result.tables?.length || 0} table(s)`, "success");
    });
  }

  async function autoConfigureDbFromDocs() {
    if (!knowledgeDocs.length) {
      showToast("Upload a requirement document first so the Agent has something to match.", "warning");
      return;
    }
    await runTask("Agent selecting tables", async () => {
      let available = tables;
      if (!available.length) {
        const result = await postJson(`${apiBase}/profile/database/tables`, currentConnection());
        available = result.tables || [];
        setTables(available);
      }
      const recommendation = await postJson(`${apiBase}/profiling/database-plan`, {
        user_id: userId,
        tables: available.map((table) => ({
          schema: table.schema_name || table.schema || "",
          table: table.table_name || table.table || "",
        })),
        custom_requirements: "",
        document_ids: knowledgeDocs.map((doc) => doc.id),
        max_tables: 3,
      });
      const recommended = (recommendation.recommended_tables || []).map((table) => ({
        schema_name: table.schema_name,
        table_name: table.table_name,
      }));
      if (!recommended.length) {
        showToast(recommendation.questions?.[0] || "No table matched the uploaded documents.", "warning");
        return;
      }
      setSelectedTables(recommended);
      setSelectedTable(recommended[0]);
      showToast(`Agent selected ${recommended.length} table(s). Review then inspect them.`, "success");
    });
  }

  /* ---- checks ----------------------------------------------------------- */

  function togglePii(row, isPii) {
    profiling.upsertPiiPolicy({
      column: row.column,
      is_pii: isPii,
      pii_type: row.pii_type,
      confidence: row.confidence,
      masking: isPii ? row.masking === "none" ? row.recommended_masking || "partial" : row.masking : "none",
      decided_by: "user",
      reason: isPii ? row.reason : "Cleared by a reviewer.",
    });
    setPiiPreview(null);
  }

  function changeMasking(row, masking) {
    profiling.upsertPiiPolicy({
      column: row.column,
      is_pii: true,
      pii_type: row.pii_type,
      confidence: row.confidence,
      masking,
      decided_by: "user",
      reason: row.reason,
    });
    setPiiPreview(null);
  }

  async function runMaskingPreview() {
    const rows = activeSource?.previewRows || [];
    if (!rows.length) {
      showToast("No sample rows are loaded for this source.", "warning");
      return;
    }
    setPiiPreviewLoading(true);
    try {
      setPiiPreview(await previewMasking(apiBase, { policies: config.pii_policies, rows: rows.slice(0, 20) }));
    } catch (error) {
      showToast(error.message, "critical");
    } finally {
      setPiiPreviewLoading(false);
    }
  }

  async function suggestRules() {
    if (!lastRunId) {
      showToast("Run profiling once; suggestions are derived from a previous report.", "warning");
      return;
    }
    setSuggestingRules(true);
    try {
      const suggestions = await suggestRulesForReport(apiBase, { runId: lastRunId, userId });
      profiling.addRules(suggestions);
      showToast(`Added ${suggestions.length} suggested rule(s) for review`, "success");
    } catch (error) {
      showToast(error.message, "critical");
    } finally {
      setSuggestingRules(false);
    }
  }

  /* ---- agent ------------------------------------------------------------ */

  async function askAgentForConfig(instruction, documentIds) {
    setAgentBusy(true);
    try {
      const draft = await draftProfilingConfig(apiBase, {
        instruction,
        user_id: userId,
        source_name: activeSource?.name || "",
        columns: activeColumns,
        distinct_counts: {},
        current_config: config,
        document_ids: documentIds || [],
        pii_columns: piiAssessments,
      });
      profiling.applyDraft(draft);
      setAgentDraft(draft);
      showToast(draft.used_llm ? "Agent updated the plan" : "Plan updated from your request", "success");
    } catch (error) {
      showToast(error.message, "critical");
    } finally {
      setAgentBusy(false);
    }
  }

  /* ---- run -------------------------------------------------------------- */

  async function runProfiling() {
    setRunning(true);
    setProgress({ current: 0, total: sources.length, label: "Profiling", detail: sources[0]?.name });
    await runTask("Running profiling", async () => {
      let collection;
      if (flowMode === "upload") {
        const uploadFiles = dedupeFiles(sources.map((source) => source.file).filter(Boolean));
        collection = await runFileProfiling(apiBase, {
          files: uploadFiles,
          config,
          targets: profiling.buildTargets(sources),
          userId,
          workspaceId,
        });
      } else {
        collection = await runDatabaseProfiling(apiBase, {
          connection: activeConnectionId ? null : currentConnection(),
          connection_id: activeConnectionId,
          password: activeConnectionPassword,
          targets: profiling.buildTargets(sources),
          config,
          user_id: userId,
          workspace_id: workspaceId,
        });
      }
      setProgress({ current: sources.length, total: sources.length, label: "Profiling", detail: "Done" });
      onProfileComplete?.(collection);
      showToast(`Profiled ${collection.collection_summary?.source_count ?? 0} source(s)`, "success");
    }).finally(() => {
      setRunning(false);
      setProgress(null);
    });
  }

  /* ---- render ----------------------------------------------------------- */

  const hasSources = sources.length > 0;
  const stepEnabled = { source: true, columns: hasSources, checks: hasSources, review: hasSources };
  const currentIndex = STEPS.findIndex((item) => item.id === step);

  return (
    <section className="workspace-page profiling-flow">
      <PageHeader
        eyebrow="Profiling"
        title={titleForStep(step)}
        description={descriptionForStep(step)}
        actions={
          hasSources ? (
            <span className="flow-source-chip">
              {flowMode === "upload" ? <FileText size={14} /> : <Database size={14} />}
              {sources.length} source(s), {profiling.summary.columnCount} column(s)
            </span>
          ) : null
        }
      />

      <div className="workspace-tabs" role="tablist" aria-label="Profiling steps">
        {STEPS.map((item, index) => (
          <React.Fragment key={item.id}>
            <button
              className={`${step === item.id ? "active" : ""} ${index < currentIndex ? "complete" : ""}`}
              disabled={!stepEnabled[item.id]}
              onClick={() => setStep(item.id)}
              role="tab"
              aria-selected={step === item.id}
            >
              <span>{item.number}</span>
              <strong>{item.label}</strong>
              {!stepEnabled[item.id] ? <small>Locked</small> : null}
            </button>
            {index < STEPS.length - 1 ? (
              <i className={`workspace-step-line ${index < currentIndex ? "complete" : ""}`} aria-hidden="true" />
            ) : null}
          </React.Fragment>
        ))}
      </div>

      {hasSources && step !== "source" ? (
        <AgentConfigBar
          busy={agentBusy}
          draft={agentDraft}
          knowledgeDocs={knowledgeDocs}
          onUploadDocs={uploadKnowledgeDocs}
          onSubmit={askAgentForConfig}
          onDismiss={() => setAgentDraft(null)}
        />
      ) : null}

      <div className="workspace-step-content" key={step}>
        {step === "source" ? (
          <DataSourcesView
            flowMode={flowMode}
            setFlowMode={setFlowMode}
            files={files}
            setFiles={setFiles}
            onInspectFiles={inspectFiles}
            dbValues={dbValues}
            setDbValues={setDbValues}
            dbStatus={dbStatus}
            onTestConnection={testConnection}
            testingConnection={testingConnection}
            connections={connections}
            canStoreSecrets={canStoreSecrets}
            connectionBusyId={connectionBusyId}
            onUseConnection={useSavedConnection}
            onTestSavedConnection={testSaved}
            onDeleteConnection={removeConnection}
            onSaveConnection={handleSaveConnection}
            selectedSource={selectedSource}
            setSelectedSource={setSelectedSource}
            tables={tables}
            selectedTable={selectedTable}
            setSelectedTable={setSelectedTable}
            selectedTables={selectedTables}
            setSelectedTables={setSelectedTables}
            dbInputMode={dbInputMode}
            setDbInputMode={setDbInputMode}
            dbQuery={dbQuery}
            setDbQuery={setDbQuery}
            listDbTables={listDbTables}
            autoConfigureDbFromDocs={autoConfigureDbFromDocs}
            onInspectDatabase={inspectDatabaseTables}
            onInspectQuery={inspectQuery}
            loading={inspecting ? "Inspecting sources" : loading}
          />
        ) : null}

        {step === "columns" ? (
          <ColumnsStep
            sources={sources}
            activeSourceIndex={activeSourceIndex}
            onSelectSource={setActiveSourceIndex}
            selectedColumnsFor={profiling.selectedColumnsFor}
            onToggleColumn={profiling.toggleSourceColumn}
            onSetColumns={profiling.setSourceColumns}
            piiByColumn={piiByColumn}
            previewRows={activeSource?.previewRows || []}
            onContinue={() => setStep("checks")}
          />
        ) : null}

        {step === "checks" ? (
          <ChecksStep
            catalog={catalog}
            config={config}
            columns={activeColumns}
            piiAssessments={piiAssessments}
            maskingStrategies={catalog?.masking_strategies}
            eligibility={eligibility}
            piiPreview={piiPreview}
            piiPreviewLoading={piiPreviewLoading}
            onToggleMetric={profiling.toggleMetric}
            onToggleSection={profiling.toggleSection}
            onSetOption={profiling.setOption}
            onAddRule={profiling.addRule}
            onUpdateRule={profiling.updateRule}
            onRemoveRule={profiling.removeRule}
            onSuggestRules={suggestRules}
            suggestingRules={suggestingRules}
            onAddTest={profiling.addTest}
            onUpdateTest={profiling.updateTest}
            onRemoveTest={profiling.removeTest}
            onTogglePii={togglePii}
            onChangeMasking={changeMasking}
            onToggleMaskingEnabled={(value) => profiling.patch({ pii_masking_enabled: value })}
            onToggleDetectionEnabled={(value) => profiling.patch({ pii_detection_enabled: value })}
            onPreviewMasking={runMaskingPreview}
            onContinue={() => setStep("review")}
          />
        ) : null}

        {step === "review" ? (
          <ReviewStep
            sources={sources}
            config={config}
            selectedColumnsFor={profiling.selectedColumnsFor}
            eligibility={eligibility}
            running={running}
            progress={progress}
            onRun={runProfiling}
            onEditStep={setStep}
          />
        ) : null}
      </div>
    </section>
  );
}

function titleForStep(step) {
  return {
    source: "Choose a data source",
    columns: "Select the columns to profile",
    checks: "Configure metrics, rules, tests and masking",
    review: "Review the plan and run",
  }[step];
}

function descriptionForStep(step) {
  return {
    source: "Upload files or a folder, or connect to a database. Both paths continue through the same flow.",
    columns: "Sensitive columns are flagged here so scope and privacy are decided together.",
    checks: "Everything this run will compute, assert and hide.",
    review: "Nothing has run yet. Confirm the plan, then start profiling.",
  }[step];
}

function dedupeByColumn(assessments) {
  const byColumn = new Map();
  assessments.forEach((item) => {
    const existing = byColumn.get(item.column);
    if (!existing || (item.confidence || 0) > (existing.confidence || 0)) byColumn.set(item.column, item);
  });
  return Array.from(byColumn.values());
}

function dedupeFiles(files) {
  const seen = new Set();
  return files.filter((file) => {
    const key = `${file.name}-${file.size}-${file.lastModified}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function distinctCountsFromRows(columns, rows) {
  return Object.fromEntries(
    columns.map((column) => [
      column.name,
      new Set(rows.map((row) => row[column.name]).filter((value) => value !== null && value !== undefined)).size,
    ]),
  );
}

/* A query result has no server-side detection pass, so the preview rows are
 * classified here using the same name and value signals the backend uses. */
function assessRowsClientSide(columns, rows) {
  const NAME_HINTS = [
    [/email|e_mail/i, "email", "partial"],
    [/phone|mobile|sdt/i, "phone", "partial"],
    [/first_name|last_name|full_name|customer_name|ho_ten/i, "person_name", "redact"],
    [/address|street|zip|postal|dia_chi/i, "address", "redact"],
    [/ssn|passport|national_id|cccd|cmnd|tax_id/i, "national_identifier", "partial"],
    [/card_number|credit_card|iban|bank_account/i, "financial_account", "partial"],
    [/ip_address|client_ip/i, "ip_address", "partial"],
    [/dob|birth/i, "date_of_birth", "full"],
    [/customer_id|user_id|student_id|patient_id/i, "person_identifier", "hash"],
  ];
  const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

  return columns
    .map((column) => {
      const hint = NAME_HINTS.find(([pattern]) => pattern.test(column.name));
      const values = rows.map((row) => row[column.name]).filter(Boolean).map(String);
      const emailRatio = values.length
        ? values.filter((value) => EMAIL.test(value)).length / values.length
        : 0;

      if (!hint && emailRatio < 0.6) return null;
      const [, piiType, masking] = hint || [null, "email", "partial"];
      return {
        column: column.name,
        data_type: column.data_type,
        is_pii: true,
        pii_type: piiType,
        confidence: hint ? 0.8 : emailRatio,
        recommended_masking: masking,
        sample_values: [],
        reason: hint ? "Column name suggests sensitive data." : "Values match an email pattern.",
      };
    })
    .filter(Boolean);
}
