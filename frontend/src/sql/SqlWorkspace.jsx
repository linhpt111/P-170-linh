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
  runQuery,
  saveQuery,
  saveQueryAsTable,
} from "../services/dataApi.js";
import { CodeEditor, selectionOrAll } from "./CodeEditor.jsx";
import { ResultChart } from "./ResultChart.jsx";
import { ResultTable } from "./ResultTable.jsx";
import { SchemaBrowser } from "./SchemaBrowser.jsx";
import { defaultQueryFor } from "./sqlText.js";
import { Kbd, MOD_KEY, Spinner, usePrompt, useResizer } from "../workbench/primitives.jsx";

const RESULT_PAGE = 500;
const draftKey = (workspaceId) => `profiling-agent.sql.${workspaceId}`;

export function SqlWorkspace({
  apiBase,
  userId,
  workspaceId,
  folderId,
  datasets,
  activeDataset,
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
  const viewRef = useRef(null);
  const abortRef = useRef(null);
  const prompt = usePrompt();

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
    [apiBase, userId, workspaceId, historyOpen, onTablesChanged],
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

  const schema = useMemo(
    () => Object.fromEntries(datasets.map((dataset) => [dataset.table_name, dataset.columns.map((column) => column.name)])),
    [datasets],
  );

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
      const name = await prompt.ask({ title: "Save query", label: "Name", initial: activeDataset ? `${activeDataset.table_name} query` : "Untitled query" });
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
    const name = await prompt.ask({ title: "Save result as table", label: "Table name", initial: "query_result", confirm: "Create table" });
    if (!name) return;
    try {
      const dataset = await saveQueryAsTable(apiBase, { user_id: userId, workspace_id: workspaceId, folder_id: null, sql: lastSql, name });
      onTablesChanged?.();
      showToast(`Created table ${dataset.table_name} (${dataset.row_count.toLocaleString()} rows)`, "success");
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  async function download() {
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
            <strong><Database size={14} /> Schema Browser</strong>
            <button type="button" className="wb-icon-button" onClick={() => setSchemaOpen(false)} aria-label="Hide tables"><PanelLeftClose size={14} /></button>
          </header>
          <SchemaBrowser
            datasets={datasets}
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
              <button type="button" className="wb-icon-button" onClick={() => setSchemaOpen(true)} aria-label="Show tables"><PanelLeftOpen size={14} /></button>
            ) : null}
            <strong>SQL Editor</strong>
            {openQuery ? (
              <span className="wb-query-name">
                {openQuery.name}
                {dirty ? <em className="wb-unsaved">Unsaved</em> : null}
              </span>
            ) : null}
            <span className="wb-pane-spacer" />
            <button type="button" className="wb-text-button" onClick={format} title="Format SQL"><Wand2 size={14} /> Format</button>
            <button type="button" className="wb-text-button" onClick={save} title={`Save (${MOD_KEY} S)`}><Save size={14} /> Save</button>
            <button type="button" className={`wb-text-button ${historyOpen ? "active" : ""}`} onClick={() => setHistoryOpen((value) => !value)}><History size={14} /> History</button>
            <button
              type="button"
              className="primary-button wb-run"
              onClick={() => execute(selectionOrAll(viewRef.current) || sql)}
              disabled={running || !sql.trim()}
            >
              {running ? <Spinner size={13} /> : <Play size={13} />} Execute <Kbd>{MOD_KEY} ↵</Kbd>
            </button>
            <button type="button" className="wb-icon-button" onClick={() => setMaximized(maximized === "editor" ? null : "editor")} aria-label="Maximise editor">
              {maximized === "editor" ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </header>
          <div className="wb-sql-code">
            <CodeEditor
              value={sql}
              onChange={setSql}
              schema={schema}
              height="100%"
              onRun={(view) => execute(selectionOrAll(view))}
              onSave={save}
              onCreateEditor={(view) => {
                viewRef.current = view;
              }}
              placeholder="SELECT * FROM your_table LIMIT 100;"
            />
          </div>
        </section>
        {maximized ? null : <div className="wb-split-y" onMouseDown={resizeEditor} role="separator" aria-label="Resize editor" />}

        <section className="wb-sql-results">
          <header className="wb-pane-head">
            <strong>Query Results</strong>
            {result ? (
              <>
                <span className="wb-meta"><Clock size={12} /> {result.elapsed_ms} ms</span>
                <span className="wb-meta">{result.total_rows.toLocaleString("en-US")} rows</span>
              </>
            ) : null}
            <span className="wb-pane-spacer" />
            {result?.columns?.length ? (
              <>
                <div className="wb-segmented small">
                  <button type="button" className={resultView === "table" ? "active" : ""} onClick={() => setResultView("table")}><Table size={13} /> Table</button>
                  <button type="button" className={resultView === "chart" ? "active" : ""} onClick={() => setResultView("chart")}><BarChart3 size={13} /> Chart</button>
                </div>
                {canSaveAsTable ? (
                  <button type="button" className="secondary-button small" onClick={saveAsTable}><Table2 size={13} /> Save as Table</button>
                ) : null}
                {canSaveAsTable ? (
                  <button type="button" className="secondary-button small" onClick={download}><Download size={13} /> Download CSV</button>
                ) : null}
              </>
            ) : null}
            <button type="button" className="wb-icon-button" onClick={() => setMaximized(maximized === "results" ? null : "results")} aria-label="Maximise results">
              {maximized === "results" ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </header>
          <div className="wb-sql-results-body">
            {running && !result ? <div className="wb-pad"><Spinner label="Running" /></div> : null}
            {error ? (
              <div className="wb-sql-error">
                <AlertCircle size={16} />
                <div>
                  <strong>Query failed</strong>
                  <pre>{error}</pre>
                  <button type="button" className="wb-link" onClick={() => onAskAssistant(`This SQL failed:\n\n\`\`\`sql\n${lastSql || sql}\n\`\`\`\n\nError: ${error}\n\nWhat is wrong and how do I fix it?`)}>
                    <MessageSquare size={12} /> Ask the assistant to fix it
                  </button>
                </div>
              </div>
            ) : null}
            {!result && !error && !running ? (
              <div className="wb-sql-hint">
                <p>Execute a query to see results.</p>
                <p className="wb-muted">
                  <Kbd>{MOD_KEY} ↵</Kbd> runs the selection, or everything. Double-click a table on the left to query it. Statements run in
                  order; tables you create appear under Temporary Tables.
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
                <div className="wb-sql-hint"><p>{result.message || "Done."}</p></div>
              )
            ) : null}
          </div>
          {result && result.total_rows > RESULT_PAGE ? (
            <footer className="wb-grid-foot">
              <span className="wb-grid-count">
                Rows {(page * RESULT_PAGE + 1).toLocaleString()} – {Math.min(result.total_rows, (page + 1) * RESULT_PAGE).toLocaleString()} of {result.total_rows.toLocaleString()}
              </span>
              <div className="wb-pager">
                <button type="button" disabled={page === 0 || running} onClick={() => execute(lastSql, page - 1)}>Previous</button>
                <span>{page + 1} / {pages}</span>
                <button type="button" disabled={page >= pages - 1 || running} onClick={() => execute(lastSql, page + 1)}>Next</button>
              </div>
            </footer>
          ) : null}
        </section>
      </div>

      {historyOpen ? (
        <aside className="wb-sql-history">
          <header>
            <strong>History</strong>
            <button
              type="button"
              className="wb-icon-button"
              onClick={async () => {
                await clearQueryHistory(apiBase, { userId, workspaceId });
                setHistory([]);
              }}
              aria-label="Clear history"
            >
              <Trash2 size={14} />
            </button>
            <button type="button" className="wb-icon-button" onClick={() => setHistoryOpen(false)} aria-label="Close history"><X size={14} /></button>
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
                title="Click to load, double-click to run"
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
            {!history.length ? <p className="wb-muted wb-pad">Queries you run appear here.</p> : null}
          </div>
        </aside>
      ) : null}
      {prompt.element}
    </div>
  );
}

function loadDraft(workspaceId) {
  try {
    return window.localStorage.getItem(draftKey(workspaceId));
  } catch {
    return null;
  }
}
