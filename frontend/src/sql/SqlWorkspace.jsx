/* SQL: schema on the left, the editor above, results below, history on demand.
 *
 * Scripts run in order and the last statement's result is paged on the server,
 * so a query over millions of rows only ships the page on screen. Statements
 * that change tables refresh the sidebar. */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format as formatSql } from "sql-formatter";
import {
  AlertCircle,
  BarChart3,
  Clock,
  Database,
  Download,
  History,
  Lightbulb,
  Maximize2,
  Minimize2,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Save,
  Table,
  Table2,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  clearQueryHistory,
  downloadQueryResult,
  fetchQueryHistory,
  importDatabase,
  rowsToCsv,
  runQuery,
  saveBlob,
  saveQuery,
  saveQueryAsTable,
} from "../services/dataApi.js";
import { connectionSchema, databaseLabel, queryConnection, quoteForDatabase } from "../services/api.js";
import { columnKind } from "../engine/workspace.js";
import { analyseQuery } from "./tips.js";
import { CodeEditor, selectionOrAll } from "./CodeEditor.jsx";
import { ResultChart } from "./ResultChart.jsx";
import { ResultTable } from "./ResultTable.jsx";
import { SchemaBrowser } from "./SchemaBrowser.jsx";
import { defaultQueryFor } from "./sqlText.js";
import { Kbd, MOD_KEY, Spinner, usePrompt, useResizer } from "../workbench/primitives.jsx";
import { t } from "../i18n/index.js";

const RESULT_PAGE = 500;
const draftKey = (workspaceId) => `profiling-agent.sql.${workspaceId}`;
const TARGET_KEY = "vdagent.sql.target";
const LIVE_ROW_LIMIT = 1000;

export function SqlWorkspace({
  apiBase,
  userId,
  workspaceId,
  folderId,
  datasets,
  activeDataset,
  connections = [],
  savedQuery,
  command,
  onTablesChanged,
  onSavedQuery,
  onAskAssistant,
  showToast,
}) {
  const [sql, setSql] = useState(() => loadDraft(workspaceId) ?? (activeDataset ? defaultQueryFor(activeDataset) : ""));
  const [openQuery, setOpenQuery] = useState(null);
  const [result, setResult] = useState(null);
  const [lastSql, setLastSql] = useState("");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [resultView, setResultView] = useState("table");
  const [page, setPage] = useState(0);
  // The side panels overlay the editor on a phone, so they start closed there.
  const [schemaOpen, setSchemaOpen] = useState(() => window.innerWidth >= 860);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState([]);
  const [editorHeight, setEditorHeight] = useState(280);
  const [maximized, setMaximized] = useState(null);
  const [target, setTarget] = useState(() => {
    try {
      return window.localStorage.getItem(TARGET_KEY) || "local";
    } catch {
      return "local";
    }
  });
  const [remoteTables, setRemoteTables] = useState([]);
  const [tipsOpen, setTipsOpen] = useState(false);
  const viewRef = useRef(null);
  const abortRef = useRef(null);
  const secretsRef = useRef(new Map());
  const prompt = usePrompt();

  // A saved connection that was removed falls back to the browser's DuckDB.
  const connection = connections.find((item) => item.id === target) || null;
  const live = Boolean(connection);

  useEffect(() => {
    try {
      window.localStorage.setItem(TARGET_KEY, connection ? connection.id : "local");
    } catch {
      // Remembering the target is a convenience.
    }
  }, [connection]);

  /* The password of a connection saved without one, asked once per session. */
  async function secretFor(item) {
    if (item.has_secret) return null;
    if (secretsRef.current.has(item.id)) return secretsRef.current.get(item.id);
    const password = await prompt.ask({ title: `Password for ${item.name}`, label: t("Password"), type: "password", confirm: t("Connect") });
    if (password) secretsRef.current.set(item.id, password);
    return password;
  }

  useEffect(() => {
    if (!connection) {
      setRemoteTables([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const password = await secretFor(connection);
        const tables = await connectionSchema(apiBase, connection.id, { userId, password });
        if (cancelled) return;
        setRemoteTables(
          tables.map((item) => ({
            id: `${connection.id}:${item.schema}.${item.table}`,
            table_name: `${item.schema}.${item.table}`,
            sql_name: `${quoteForDatabase(connection.type, item.schema)}.${quoteForDatabase(connection.type, item.table)}`,
            row_count: null,
            columns: item.columns.map((column) => ({ ...column, kind: columnKind(sourceType(column.type)) })),
          })),
        );
      } catch (problem) {
        if (!cancelled) {
          setRemoteTables([]);
          showToast(problem.message, "critical");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.id, apiBase, userId]);

  const dirty = openQuery ? openQuery.sql !== sql : false;

  useEffect(() => {
    try {
      window.localStorage.setItem(draftKey(workspaceId), sql);
    } catch {
      // Draft persistence is a convenience.
    }
  }, [sql, workspaceId]);

  useEffect(() => {
    const draft = loadDraft(workspaceId);
    setSql(draft ?? (activeDataset ? defaultQueryFor(activeDataset) : ""));
    setResult(null);
    setError("");
    setOpenQuery(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  useEffect(() => {
    if (!savedQuery) return;
    setOpenQuery(savedQuery);
    setSql(savedQuery.sql);
  }, [savedQuery?.id]);

  const execute = useCallback(
    async (text, nextPage = 0) => {
      const statement = (text ?? "").trim();
      if (!statement) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      setError("");
      try {
        if (connection) {
          const password = await secretFor(connection);
          const started = performance.now();
          const answer = await queryConnection(apiBase, connection.id, { userId, password, sql: statement, limit: LIVE_ROW_LIMIT });
          const columns = answer.columns.map((column) => ({ ...column, kind: columnKind(column.type) }));
          setResult({
            columns,
            rows: answer.rows,
            total_rows: answer.rows.length,
            truncated: answer.truncated,
            offset: 0,
            limit: LIVE_ROW_LIMIT,
            elapsed_ms: answer.elapsed_ms ?? Math.round(performance.now() - started),
            statement_type: "SELECT",
            statements_executed: 1,
            message: columns.length ? null : "Statement executed.",
            live: true,
          });
          setLastSql(statement);
          setPage(0);
          return;
        }
        const next = await runQuery(
          apiBase,
          { user_id: userId, workspace_id: workspaceId, sql: statement, offset: nextPage * RESULT_PAGE, limit: RESULT_PAGE, source: "editor" },
          controller.signal,
        );
        setResult(next);
        setLastSql(statement);
        setPage(nextPage);
        if (next.tables_changed) onTablesChanged?.();
        if (historyOpen && nextPage === 0) loadHistory();
      } catch (problem) {
        if (problem.name === "AbortError") return;
        setError(problem.message);
        setResult(null);
        if (historyOpen) loadHistory();
      } finally {
        if (abortRef.current === controller) setRunning(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apiBase, userId, workspaceId, historyOpen, onTablesChanged, connection],
  );

  useEffect(() => {
    if (!command?.sql) return;
    setSql(command.sql);
    setOpenQuery(null);
    if (command.run) execute(command.sql);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.nonce]);

  async function loadHistory() {
    try {
      setHistory(await fetchQueryHistory(apiBase, { userId, workspaceId }));
    } catch {
      setHistory([]);
    }
  }

  useEffect(() => {
    if (historyOpen) loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyOpen, workspaceId]);

  const browsed = live ? remoteTables : datasets;
  const schema = useMemo(
    () => Object.fromEntries(browsed.map((dataset) => [dataset.table_name, dataset.columns.map((column) => column.name)])),
    [browsed],
  );
  const tips = useMemo(() => (live ? [] : analyseQuery(sql, datasets)), [live, sql, datasets]);

  function insertText(text) {
    const view = viewRef.current;
    if (!view) {
      setSql((current) => `${current}${text}`);
      return;
    }
    const { from, to } = view.state.selection.main;
    view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
    view.focus();
  }

  function format() {
    try {
      setSql(formatSql(sql, { language: "duckdb", keywordCase: "upper", tabWidth: 2 }));
    } catch (problem) {
      showToast(`Could not format: ${problem.message}`, "warning");
    }
  }

  async function save() {
    if (!sql.trim()) return;
    try {
      if (openQuery) {
        const saved = await saveQuery(apiBase, { id: openQuery.id, user_id: userId, workspace_id: workspaceId, folder_id: openQuery.folder_id, name: openQuery.name, sql });
        setOpenQuery(saved);
        onSavedQuery?.(saved, false);
        showToast(`Saved "${saved.name}"`, "success");
        return;
      }
      const name = await prompt.ask({ title: t("Save query"), label: t("Name"), initial: activeDataset ? `${activeDataset.table_name} query` : "Untitled query" });
      if (!name) return;
      const saved = await saveQuery(apiBase, { user_id: userId, workspace_id: workspaceId, folder_id: folderId, name, sql });
      setOpenQuery(saved);
      onSavedQuery?.(saved, true);
      showToast(`Saved "${saved.name}"`, "success");
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  async function saveAsTable() {
    const name = await prompt.ask({ title: t("Save result as table"), label: t("Table name"), initial: "query_result", confirm: t("Create table") });
    if (!name) return;
    if (connection) {
      try {
        const password = await secretFor(connection);
        const dataset = await importDatabase(apiBase, { connection_id: connection.id, password, query: lastSql, name, user_id: userId });
        onTablesChanged?.();
        showToast(`Copied ${dataset.row_count.toLocaleString()} rows into ${dataset.table_name}`, "success");
      } catch (problem) {
        showToast(problem.message, "critical");
      }
      return;
    }
    try {
      const dataset = await saveQueryAsTable(apiBase, { user_id: userId, workspace_id: workspaceId, folder_id: null, sql: lastSql, name });
      onTablesChanged?.();
      showToast(`Created table ${dataset.table_name} (${dataset.row_count.toLocaleString()} rows)`, "success");
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  async function download() {
    if (result?.live) {
      saveBlob(new Blob([rowsToCsv(result.columns, result.rows)], { type: "text/csv" }), "query_result.csv");
      return;
    }
    try {
      await downloadQueryResult(apiBase, { user_id: userId, workspace_id: workspaceId, sql: lastSql, format: "csv" });
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  const resizeEditor = useResizer({ value: editorHeight, onChange: setEditorHeight, min: 120, max: 900, axis: "y" });
  const pages = result ? Math.max(1, Math.ceil(result.total_rows / RESULT_PAGE)) : 1;
  const canSaveAsTable = result && ["SELECT"].includes(result.statement_type) && result.statements_executed === 1;

  return (
    <div className={`wb-sql ${maximized ? `max-${maximized}` : ""}`}>
      {schemaOpen ? (
        <aside className="wb-sql-schema">
          <header>
            <strong><Database size={14} />{" "}{t("Schema Browser")}</strong>
            <button type="button" className="wb-icon-button" onClick={() => setSchemaOpen(false)} aria-label={t("Hide tables")}><PanelLeftClose size={14} /></button>
          </header>
          <SchemaBrowser
            datasets={browsed}
            activeDatasetId={activeDataset?.id}
            onInsert={insertText}
            onQueryTable={(dataset) => {
              const text = defaultQueryFor(dataset);
              setSql(text);
              execute(text);
            }}
          />
        </aside>
      ) : null}

      <div className="wb-sql-main">
        <section className="wb-sql-editor" style={maximized === "editor" ? undefined : { height: editorHeight }}>
          <header className="wb-pane-head">
            {!schemaOpen ? (
              <button type="button" className="wb-icon-button" onClick={() => setSchemaOpen(true)} aria-label={t("Show tables")}><PanelLeftOpen size={14} /></button>
            ) : null}
            <strong>{t("SQL Editor")}</strong>
            {connections.length ? <select
              className="wb-run-target"
              value={connection ? connection.id : "local"}
              onChange={(event) => {
                setTarget(event.target.value);
                setResult(null);
                setError("");
              }}
              aria-label={t("Run on")}
              title={t("Where the query runs")}
            >
              <option value="local">{t("This browser · DuckDB")}</option>
              {connections.map((item) => (
                <option key={item.id} value={item.id}>{databaseLabel(item.type)} · {item.name}</option>
              ))}
            </select> : null}
            {openQuery ? (
              <span className="wb-query-name">
                {openQuery.name}
                {dirty ? <em className="wb-unsaved">{t("Unsaved")}</em> : null}
              </span>
            ) : null}
            <span className="wb-pane-spacer" />
            {!live ? (
              <button type="button" className={`wb-text-button ${tipsOpen ? "active" : ""}`} onClick={() => setTipsOpen((value) => !value)} title={t("Performance tips")}>
                <Lightbulb size={14} />{" "}{t("Tips")}{tips.length ? <span className="wb-tip-count">{tips.length}</span> : null}
              </button>
            ) : null}
            <button type="button" className="wb-text-button" onClick={format} title={t("Format SQL")}><Wand2 size={14} />{" "}{t("Format")}</button>
            <button type="button" className="wb-text-button" onClick={save} title={`Save (${MOD_KEY} S)`}><Save size={14} />{" "}{t("Save")}</button>
            <button type="button" className={`wb-text-button ${historyOpen ? "active" : ""}`} onClick={() => setHistoryOpen((value) => !value)}><History size={14} />{" "}{t("History")}</button>
            <button
              type="button"
              className="primary-button wb-run"
              onClick={() => execute(selectionOrAll(viewRef.current) || sql)}
              disabled={running || !sql.trim()}
            >
              {running ? <Spinner size={13} /> : <Play size={13} />}{" "}{t("Execute")}{" "}<Kbd>{MOD_KEY} ↵</Kbd>
            </button>
            <button type="button" className="wb-icon-button" onClick={() => setMaximized(maximized === "editor" ? null : "editor")} aria-label={t("Maximise editor")}>
              {maximized === "editor" ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </header>
          {tipsOpen && !live ? (
            <div className="wb-sql-tips" role="region" aria-label={t("Performance tips")}>
              {tips.length ? tips.map((tip) => (
                <div key={tip.id} className={`wb-sql-tip ${tip.level}`}>
                  <Lightbulb size={13} />
                  <div>
                    <strong>{t(tip.title)}</strong>
                    <p>{t(tip.detail)}</p>
                  </div>
                  {tip.fix ? <button type="button" className="secondary-button small" onClick={() => setSql(tip.fix.sql)}>{t(tip.fix.label)}</button> : null}
                </div>
              )) : <p className="wb-muted">{t("No suggestions for this query.")}</p>}
            </div>
          ) : null}
          <div className="wb-sql-code">
            <CodeEditor
              value={sql}
              onChange={setSql}
              schema={schema}
              dialect={live ? connection?.type : "duckdb"}
              height="100%"
              onRun={(view) => execute(selectionOrAll(view))}
              onSave={save}
              onCreateEditor={(view) => {
                viewRef.current = view;
              }}
              placeholder={t("SELECT * FROM your_table LIMIT 100;")}
            />
          </div>
        </section>
        {maximized ? null : <div className="wb-split-y" onMouseDown={resizeEditor} role="separator" aria-label={t("Resize editor")} />}

        <section className="wb-sql-results">
          <header className="wb-pane-head">
            <strong>{t("Query Results")}</strong>
            {result ? (
              <>
                <span className="wb-meta"><Clock size={12} /> {result.elapsed_ms}{" "}{t("ms")}</span>
                <span className="wb-meta">{result.total_rows.toLocaleString("en-US")}{result.truncated ? "+" : ""}{" "}{t("rows")}</span>
                {result.live ? <span className="wb-meta">{t("first")}{" "}{LIVE_ROW_LIMIT.toLocaleString("en-US")}{" "}{t("rows · on")}{" "}{connection?.name || databaseLabel(connection?.type)}</span> : null}
              </>
            ) : null}
            <span className="wb-pane-spacer" />
            {result?.columns?.length ? (
              <>
                <div className="wb-segmented small">
                  <button type="button" className={resultView === "table" ? "active" : ""} onClick={() => setResultView("table")}><Table size={13} />{" "}{t("Table")}</button>
                  <button type="button" className={resultView === "chart" ? "active" : ""} onClick={() => setResultView("chart")}><BarChart3 size={13} />{" "}{t("Chart")}</button>
                </div>
                {canSaveAsTable ? (
                  <button type="button" className="secondary-button small" onClick={saveAsTable}><Table2 size={13} />{" "}{t("Save as Table")}</button>
                ) : null}
                {canSaveAsTable ? (
                  <button type="button" className="secondary-button small" onClick={download}><Download size={13} />{" "}{t("Download CSV")}</button>
                ) : null}
              </>
            ) : null}
            <button type="button" className="wb-icon-button" onClick={() => setMaximized(maximized === "results" ? null : "results")} aria-label={t("Maximise results")}>
              {maximized === "results" ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </header>
          <div className="wb-sql-results-body">
            {running && !result ? <div className="wb-pad"><Spinner label={t("Running")} /></div> : null}
            {error ? (
              <div className="wb-sql-error">
                <AlertCircle size={16} />
                <div>
                  <strong>{t("Query failed")}</strong>
                  <pre>{error}</pre>
                  <button type="button" className="wb-link" onClick={() => onAskAssistant(`This SQL failed:\n\n\`\`\`sql\n${lastSql || sql}\n\`\`\`\n\nError: ${error}\n\nWhat is wrong and how do I fix it?`)}>
                    <MessageSquare size={12} />{" "}{t("Ask the assistant to fix it")}</button>
                </div>
              </div>
            ) : null}
            {!result && !error && !running ? (
              <div className="wb-sql-hint">
                <p>{t("Execute a query to see results.")}</p>
                <p className="wb-muted">
                  {live ? (
                    <>{t("Queries run directly on")}{" "}<b>{connection.name}</b>{t(", read-only. Save as Table copies a result into this browser.")}</>
                  ) : (
                    <><Kbd>{MOD_KEY} ↵</Kbd>{" "}{t("runs the selection, or everything. Double-click a table on the left to query it. Statements run in order; tables you create appear under Temporary Tables.")}</>
                  )}
                </p>
              </div>
            ) : null}
            {result ? (
              result.columns.length ? (
                resultView === "chart" ? (
                  <ResultChart columns={result.columns} rows={result.rows} height={Math.max(220, (maximized === "results" ? 520 : 300))} />
                ) : (
                  <ResultTable columns={result.columns} rows={result.rows} offset={result.offset} />
                )
              ) : (
                <div className="wb-sql-hint"><p>{result.message || t("Done.")}</p></div>
              )
            ) : null}
          </div>
          {result && result.total_rows > RESULT_PAGE ? (
            <footer className="wb-grid-foot">
              <span className="wb-grid-count">{t("Rows")}{" "}{(page * RESULT_PAGE + 1).toLocaleString()} – {Math.min(result.total_rows, (page + 1) * RESULT_PAGE).toLocaleString()}{" "}{t("of")}{" "}{result.total_rows.toLocaleString()}
              </span>
              <div className="wb-pager">
                <button type="button" disabled={page === 0 || running} onClick={() => execute(lastSql, page - 1)}>{t("Previous")}</button>
                <span>{page + 1} / {pages}</span>
                <button type="button" disabled={page >= pages - 1 || running} onClick={() => execute(lastSql, page + 1)}>{t("Next")}</button>
              </div>
            </footer>
          ) : null}
        </section>
      </div>

      {historyOpen ? (
        <aside className="wb-sql-history">
          <header>
            <strong>{t("History")}</strong>
            <button
              type="button"
              className="wb-icon-button"
              onClick={async () => {
                await clearQueryHistory(apiBase, { userId, workspaceId });
                setHistory([]);
              }}
              aria-label={t("Clear history")}
            >
              <Trash2 size={14} />
            </button>
            <button type="button" className="wb-icon-button" onClick={() => setHistoryOpen(false)} aria-label={t("Close history")}><X size={14} /></button>
          </header>
          <div className="wb-history-list">
            {history.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`wb-history-entry ${entry.status}`}
                onClick={() => setSql(entry.sql)}
                onDoubleClick={() => {
                  setSql(entry.sql);
                  execute(entry.sql);
                }}
                title={t("Click to load, double-click to run")}
              >
                <code>{entry.sql}</code>
                <span className="wb-history-meta">
                  <i className={`wb-status-dot ${entry.status}`} />
                  {entry.source !== "editor" ? <em>{entry.source}</em> : null}
                  {entry.status === "success" ? `${entry.row_count.toLocaleString()} rows · ${entry.elapsed_ms} ms` : "failed"}
                  <time>{new Date(entry.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                </span>
              </button>
            ))}
            {!history.length ? <p className="wb-muted wb-pad">{t("Queries you run appear here.")}</p> : null}
          </div>
        </aside>
      ) : null}
      {prompt.element}
    </div>
  );
}

/* information_schema type names (PostgreSQL, MySQL, MariaDB), in the words columnKind knows. */
function sourceType(type) {
  const value = String(type).toLowerCase();
  if (value.startsWith("timestamp") || value === "datetime") return "TIMESTAMP";
  if (value === "date" || value.startsWith("time") || value === "year") return "DATE";
  if (/int|numeric|decimal|real|double|float|serial|money/.test(value)) return "DOUBLE";
  if (value === "boolean" || value === "bool" || value === "bit") return "BOOLEAN";
  if (/char|text|uuid|citext|enum|set|json/.test(value)) return "VARCHAR";
  return value.toUpperCase();
}

function loadDraft(workspaceId) {
  try {
    return window.localStorage.getItem(draftKey(workspaceId));
  } catch {
    return null;
  }
}
