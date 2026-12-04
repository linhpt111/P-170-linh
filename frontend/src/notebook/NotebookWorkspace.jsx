/* Notebooks: Python cells over the workspace tables, run in the browser.
 *
 * The side rail holds the notebook list, templates, the tables you can load,
 * packages and a variable inspector. Saved notebooks autosave; a new one is
 * saved the first time you press Save. */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Box,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  Download,
  Eraser,
  History,
  FilePlus2,
  FileUp,
  LayoutTemplate,
  ListTree,
  MessageSquare,
  NotebookPen,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Type,
  Variable,
} from "lucide-react";
import { deleteNotebook, fetchNotebook, saveBlob, saveNotebook } from "../services/dataApi.js";
import { CodeEditor } from "../sql/CodeEditor.jsx";
import { Markdown } from "../shared/Markdown.jsx";
import { createKernel, sanitizeHtml } from "./kernel.js";
import { fromIpynb, newCellId, toIpynb } from "./ipynb.js";
import { TEMPLATES, TEMPLATE_CATEGORIES, fillTemplate, welcomeCells } from "./templates.js";
import { IconButton, Kbd, MOD_KEY, Spinner, useConfirm } from "../workbench/primitives.jsx";
import { t } from "../i18n/index.js";

const PRELOADED = ["pandas", "numpy", "matplotlib", "micropip"];
const MAX_SAVED_OUTPUT_CHARS = 1_500_000;

const blankCell = (type = "code", source = "") => ({ id: newCellId(), type, source, outputs: [], execution_count: null });

export function NotebookWorkspace({
  apiBase,
  userId,
  workspaceId,
  folderId,
  datasets,
  activeDataset,
  notebooks,
  selectedNotebookId,
  command,
  onSaved,
  onDeleted,
  onOpenNotebook,
  onTablesChanged,
  onAskAssistant,
  showToast,
}) {
  const [notebook, setNotebook] = useState({ id: null, name: "Untitled notebook", folder_id: folderId });
  const [cells, setCells] = useState(() => welcomeCells(activeDataset).map((cell) => blankCell(cell.type, cell.source)));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeCell, setActiveCell] = useState(null);
  const [editing, setEditing] = useState({});
  // The side panel overlays the cells on a phone, so it starts closed there.
  const [panel, setPanel] = useState(() => (window.innerWidth >= 860 ? "templates" : null));
  const [runs, setRuns] = useState(() => loadRuns(workspaceId));
  const [kernelStatus, setKernelStatus] = useState({ status: "idle", detail: "" });
  const [runningAll, setRunningAll] = useState(false);
  const counter = useRef(0);
  const cellsRef = useRef(cells);
  const kernelRef = useRef(null);
  const confirm = useConfirm();
  cellsRef.current = cells;

  const kernelContext = useMemo(
    () => ({
      apiBase,
      userId,
      workspaceId,
      datasets: datasets.map(({ id, table_name, row_count, column_count }) => ({ id, table_name, row_count, column_count })),
    }),
    [apiBase, userId, workspaceId, datasets],
  );

  useEffect(() => {
    const kernel = createKernel({ context: kernelContext, onStatus: setKernelStatus, onTablesChanged });
    kernelRef.current = kernel;
    kernel.start();
    return () => kernel.dispose();
    // The kernel lives as long as the workspace view; context updates are pushed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    kernelRef.current?.updateContext(kernelContext);
  }, [kernelContext]);

  /* ---- opening and saving ------------------------------------------------ */

  const loadNotebook = useCallback(
    async (id) => {
      try {
        const loaded = await fetchNotebook(apiBase, id, userId);
        setNotebook({ id: loaded.id, name: loaded.name, folder_id: loaded.folder_id });
        setCells(loaded.cells.length ? loaded.cells : [blankCell()]);
        setDirty(false);
        setEditing({});
      } catch (problem) {
        showToast(problem.message, "critical");
      }
    },
    [apiBase, userId, showToast],
  );

  useEffect(() => {
    if (selectedNotebookId && selectedNotebookId !== notebook.id) loadNotebook(selectedNotebookId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNotebookId]);

  useEffect(() => {
    if (!command?.code) return;
    const cell = blankCell("code", command.code);
    setCells((current) => [...current, cell]);
    setActiveCell(cell.id);
    setDirty(true);
    if (command.run) window.setTimeout(() => runCell(cell.id), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.nonce]);

  const save = useCallback(
    async (silent = false) => {
      setSaving(true);
      try {
        const saved = await saveNotebook(apiBase, {
          id: notebook.id,
          user_id: userId,
          workspace_id: workspaceId,
          folder_id: notebook.folder_id ?? folderId ?? null,
          name: notebook.name.trim() || "Untitled notebook",
          cells: cellsForSaving(cellsRef.current),
        });
        const isNew = !notebook.id;
        setNotebook({ id: saved.id, name: saved.name, folder_id: saved.folder_id });
        setDirty(false);
        onSaved?.(saved, isNew);
        if (!silent) showToast(`Saved "${saved.name}"`, "success");
      } catch (problem) {
        showToast(problem.message, "critical");
      } finally {
        setSaving(false);
      }
    },
    [apiBase, userId, workspaceId, folderId, notebook, onSaved, showToast],
  );

  useEffect(() => {
    if (!dirty || !notebook.id) return undefined;
    const id = window.setTimeout(() => save(true), 2000);
    return () => window.clearTimeout(id);
  }, [dirty, cells, notebook.name, notebook.id, save]);

  async function newNotebook() {
    if (dirty && !notebook.id) {
      const ok = await confirm.confirm({ title: t("Discard this notebook?"), message: t("It has not been saved yet."), confirmLabel: t("Discard") });
      if (!ok) return;
    }
    setNotebook({ id: null, name: "Untitled notebook", folder_id: folderId });
    setCells(welcomeCells(activeDataset).map((cell) => blankCell(cell.type, cell.source)));
    setDirty(true);
    setEditing({});
    onOpenNotebook?.(null);
  }

  async function removeNotebook(item) {
    const ok = await confirm.confirm({ title: `Delete "${item.name}"?`, message: t("The notebook and its outputs are deleted. This cannot be undone.") });
    if (!ok) return;
    try {
      await deleteNotebook(apiBase, item.id, userId);
      if (item.id === notebook.id) {
        setNotebook({ id: null, name: "Untitled notebook", folder_id: folderId });
        setCells([blankCell()]);
      }
      onDeleted?.(item);
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  function importNotebook(file) {
    file.text().then((text) => {
      try {
        setCells(fromIpynb(text));
        setNotebook({ id: null, name: file.name.replace(/\.ipynb$/i, ""), folder_id: folderId });
        setDirty(true);
        // Forget the previous selection, so opening that notebook again reloads it.
        onOpenNotebook?.(null);
        showToast(`Imported ${file.name}. Save it to keep it.`, "success");
      } catch (problem) {
        showToast(problem.message, "critical");
      }
    });
  }

  /* ---- editing ----------------------------------------------------------- */

  function updateCell(id, patch) {
    setCells((current) => current.map((cell) => (cell.id === id ? { ...cell, ...patch } : cell)));
    setDirty(true);
  }

  function insertCell(type, afterId, source = "") {
    const cell = blankCell(type, source);
    setCells((current) => {
      const index = afterId ? current.findIndex((item) => item.id === afterId) : current.length - 1;
      const next = [...current];
      next.splice(index + 1, 0, cell);
      return next;
    });
    if (type === "markdown") setEditing((current) => ({ ...current, [cell.id]: true }));
    setActiveCell(cell.id);
    setDirty(true);
    return cell;
  }

  function moveCell(id, delta) {
    setCells((current) => {
      const index = current.findIndex((cell) => cell.id === id);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setDirty(true);
  }

  function deleteCell(id) {
    setCells((current) => (current.length > 1 ? current.filter((cell) => cell.id !== id) : [blankCell()]));
    setDirty(true);
  }

  /* ---- running ------------------------------------------------------------ */

  async function runCell(id, { advance = false } = {}) {
    const cell = cellsRef.current.find((item) => item.id === id);
    if (!cell) return true;
    if (cell.type === "markdown") {
      setEditing((current) => ({ ...current, [id]: false }));
      if (advance) advanceFrom(id);
      return true;
    }
    if (!cell.source.trim()) {
      if (advance) advanceFrom(id);
      return true;
    }
    setCells((current) => current.map((item) => (item.id === id ? { ...item, outputs: [], running: true } : item)));
    const result = await kernelRef.current.run(cell.source, (output) =>
      setCells((current) => current.map((item) => (item.id === id ? { ...item, outputs: appendOutput(item.outputs, output) } : item))),
    );
    counter.current += 1;
    const count = counter.current;
    setRuns((current) => {
      const next = [
        { id: `run-${Date.now()}-${count}`, code: cell.source, at: new Date().toISOString(), elapsed: result.elapsed, ok: !result.error, error: result.error?.ename || null },
        ...current,
      ].slice(0, RUN_HISTORY_LIMIT);
      saveRuns(workspaceId, next);
      return next;
    });
    setCells((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              running: false,
              execution_count: count,
              elapsed: result.elapsed,
              outputs: result.error ? [...item.outputs, { type: "error", ...result.error }] : item.outputs,
            }
          : item,
      ),
    );
    setDirty(true);
    if (advance) advanceFrom(id);
    return !result.error;
  }

  function advanceFrom(id) {
    const index = cellsRef.current.findIndex((cell) => cell.id === id);
    const next = cellsRef.current[index + 1];
    if (next) setActiveCell(next.id);
    else insertCell("code", id);
  }

  async function runAll() {
    setRunningAll(true);
    for (const cell of cellsRef.current) {
      // eslint-disable-next-line no-await-in-loop
      const ok = await runCell(cell.id);
      if (!ok) break;
    }
    setRunningAll(false);
  }

  function clearOutputs() {
    setCells((current) => current.map((cell) => ({ ...cell, outputs: [], execution_count: null })));
    setDirty(true);
  }

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key === "Enter") {
        event.preventDefault();
        runAll();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const ready = kernelStatus.status === "ready";
  return (
    <div className="wb-notebook">
      <nav className="wb-nb-rail" aria-label={t("Notebook tools")}>
        <IconButton icon={ListTree} label={t("Notebooks")} active={panel === "notebooks"} onClick={() => setPanel(panel === "notebooks" ? null : "notebooks")} />
        <IconButton icon={LayoutTemplate} label={t("Templates")} active={panel === "templates"} onClick={() => setPanel(panel === "templates" ? null : "templates")} />
        <IconButton icon={Database} label={t("Tables")} active={panel === "tables"} onClick={() => setPanel(panel === "tables" ? null : "tables")} />
        <IconButton icon={Box} label={t("Packages")} active={panel === "packages"} onClick={() => setPanel(panel === "packages" ? null : "packages")} />
        <IconButton icon={Variable} label={t("Variables")} active={panel === "variables"} onClick={() => setPanel(panel === "variables" ? null : "variables")} />
        <IconButton icon={History} label={t("Run history")} active={panel === "history"} onClick={() => setPanel(panel === "history" ? null : "history")} />
      </nav>

      {panel ? (
        <aside className="wb-nb-panel">
          {panel === "notebooks" ? (
            <NotebookList
              notebooks={notebooks}
              currentId={notebook.id}
              onOpen={(item) => onOpenNotebook?.(item.id)}
              onNew={newNotebook}
              onDelete={removeNotebook}
              onImport={importNotebook}
            />
          ) : null}
          {panel === "templates" ? (
            <TemplatesPanel
              dataset={activeDataset}
              onUse={(code) => {
                const cell = insertCell("code", activeCell || cellsRef.current[cellsRef.current.length - 1]?.id, code);
                if (ready) window.setTimeout(() => runCell(cell.id), 0);
              }}
              showToast={showToast}
            />
          ) : null}
          {panel === "tables" ? (
            <TablesPanel datasets={datasets} onInsert={(code) => insertCell("code", activeCell || cellsRef.current[cellsRef.current.length - 1]?.id, code)} />
          ) : null}
          {panel === "packages" ? <PackagesPanel kernel={kernelRef.current} ready={ready} showToast={showToast} /> : null}
          {panel === "variables" ? <VariablesPanel kernel={kernelRef.current} ready={ready} cells={cells} /> : null}
          {panel === "history" ? (
            <RunHistoryPanel
              runs={runs}
              onInsert={(code) => insertCell("code", activeCell || cellsRef.current[cellsRef.current.length - 1]?.id, code)}
              onClear={() => {
                setRuns([]);
                saveRuns(workspaceId, []);
              }}
            />
          ) : null}
        </aside>
      ) : null}

      <section className="wb-nb-main">
        <header className="wb-nb-toolbar">
          <NotebookPen size={15} />
          <input
            className="wb-nb-title"
            value={notebook.name}
            onChange={(event) => {
              setNotebook((current) => ({ ...current, name: event.target.value }));
              setDirty(true);
            }}
            aria-label={t("Notebook name")}
          />
          {dirty ? (
            <span className="wb-unsaved"><AlertCircle size={12} /> {notebook.id ? t("Saving…") : t("Unsaved")}</span>
          ) : (
            <span className="wb-saved"><CheckCircle2 size={12} />{" "}{t("Saved")}</span>
          )}
          <span className="wb-pane-spacer" />
          <button type="button" className="wb-text-button" onClick={() => insertCell("code", activeCell)}><Plus size={14} />{" "}{t("Code")}</button>
          <button type="button" className="wb-text-button" onClick={() => insertCell("markdown", activeCell)}><Plus size={14} />{" "}{t("Text")}</button>
          <button type="button" className="wb-text-button" onClick={runAll} disabled={!ready || runningAll}>
            {runningAll ? <Spinner size={13} /> : <Play size={14} />}{" "}{t("Run all")}{" "}<Kbd>{MOD_KEY} ⇧ ↵</Kbd>
          </button>
          <IconButton icon={Eraser} label={t("Clear outputs")} onClick={clearOutputs} />
          <IconButton icon={RotateCcw} label={t("Restart Python")} onClick={() => { counter.current = 0; kernelRef.current?.restart(); }} />
          <IconButton icon={Download} label={t("Export as .ipynb")} onClick={() => saveBlob(new Blob([toIpynb(notebook.name, cells)], { type: "application/json" }), `${notebook.name || "notebook"}.ipynb`)} />
          <button type="button" className="primary-button small" onClick={() => save()} disabled={saving}>
            {saving ? <Spinner size={13} /> : <Save size={13} />}{" "}{t("Save")}</button>
          <KernelBadge status={kernelStatus} />
        </header>

        {kernelStatus.status === "error" ? (
          <div className="wb-nb-banner error">
            <AlertCircle size={14} />{" "}{t("Python could not start:")}{" "}{t(kernelStatus.detail)}{t(". Notebooks need internet access to download Python the first time.")}<button type="button" className="wb-link" onClick={() => kernelRef.current?.restart()}>{t("Retry")}</button>
          </div>
        ) : null}
        {kernelStatus.status === "loading" ? (
          <div className="wb-nb-banner"><Spinner size={13} label={`${kernelStatus.detail || t("Starting Python")}… (first start downloads about 30 MB)`} /></div>
        ) : null}

        <div className="wb-nb-cells">
          {cells.map((cell, index) => (
            <NotebookCell
              key={cell.id}
              cell={cell}
              index={index}
              total={cells.length}
              active={activeCell === cell.id}
              editing={Boolean(editing[cell.id]) || !cell.source}
              ready={ready}
              onFocus={() => setActiveCell(cell.id)}
              onChange={(source) => updateCell(cell.id, { source })}
              onRun={(advance) => runCell(cell.id, { advance })}
              onEdit={() => setEditing((current) => ({ ...current, [cell.id]: true }))}
              onMove={(delta) => moveCell(cell.id, delta)}
              onDelete={() => deleteCell(cell.id)}
              onToggleType={() => updateCell(cell.id, { type: cell.type === "code" ? "markdown" : "code", outputs: [] })}
              onInsertBelow={(type) => insertCell(type, cell.id)}
              onAskAssistant={onAskAssistant}
            />
          ))}
          <div className="wb-nb-add">
            <button type="button" onClick={() => insertCell("code")}><Code2 size={13} />{" "}{t("Code cell")}</button>
            <button type="button" onClick={() => insertCell("markdown")}><Type size={13} />{" "}{t("Text cell")}</button>
          </div>
        </div>
      </section>
      {confirm.element}
    </div>
  );
}

function NotebookCell({ cell, index, total, active, editing, ready, onFocus, onChange, onRun, onEdit, onMove, onDelete, onToggleType, onInsertBelow, onAskAssistant }) {
  const error = cell.outputs.find((output) => output.type === "error");
  return (
    <div className={`wb-cell-block ${cell.type} ${active ? "active" : ""} ${cell.running ? "running" : ""}`} onClick={onFocus}>
      <div className="wb-cell-gutter">
        {cell.type === "code" ? (
          <>
            <button type="button" className="wb-cell-run" onClick={(event) => { event.stopPropagation(); onRun(false); }} disabled={!ready || cell.running} aria-label={t("Run cell")}>
              {cell.running ? <Spinner size={13} /> : <Play size={13} />}
            </button>
            <span className="wb-cell-count">[{cell.running ? "*" : cell.execution_count ?? " "}]</span>
          </>
        ) : (
          <span className="wb-cell-count"><Type size={12} /></span>
        )}
      </div>
      <div className="wb-cell-body">
        <div className="wb-cell-tools">
          <IconButton icon={ArrowUp} label={t("Move up")} size={13} disabled={index === 0} onClick={() => onMove(-1)} />
          <IconButton icon={ArrowDown} label={t("Move down")} size={13} disabled={index === total - 1} onClick={() => onMove(1)} />
          <IconButton icon={cell.type === "code" ? Type : Code2} label={cell.type === "code" ? t("Make text cell") : t("Make code cell")} size={13} onClick={onToggleType} />
          <IconButton icon={Trash2} label={t("Delete cell")} size={13} onClick={onDelete} />
        </div>
        {cell.type === "markdown" && !editing ? (
          <div className="wb-cell-markdown" onDoubleClick={onEdit} title={t("Double-click to edit")}>
            <Markdown>{cell.source}</Markdown>
          </div>
        ) : (
          <CodeEditor
            value={cell.source}
            onChange={onChange}
            language={cell.type === "code" ? "python" : "markdown"}
            onRun={() => onRun(false)}
            onRunAlt={() => onRun(true)}
            lineNumbers={false}
            minHeight="38px"
            placeholder={cell.type === "code" ? t("df = await sql('SELECT …')") : t("Write notes in Markdown")}
            className="wb-cell-editor"
          />
        )}
        {cell.outputs.length ? (
          <div className="wb-cell-outputs">
            {cell.outputs.map((output, outputIndex) => <CellOutput key={outputIndex} output={output} />)}
            {error ? (
              <button type="button" className="wb-link" onClick={() => onAskAssistant(`This notebook cell failed:\n\n\`\`\`python\n${cell.source}\n\`\`\`\n\n${error.ename}: ${error.evalue}\n\nHow do I fix it?`)}>
                <MessageSquare size={12} />{" "}{t("Ask the assistant to fix it")}</button>
            ) : null}
            {cell.elapsed !== undefined && !cell.running ? <span className="wb-cell-elapsed">{formatElapsed(cell.elapsed)}</span> : null}
          </div>
        ) : null}
        {active ? (
          <div className="wb-cell-insert">
            <button type="button" onClick={(event) => { event.stopPropagation(); onInsertBelow("code"); }}><Plus size={12} />{" "}{t("Code")}</button>
            <button type="button" onClick={(event) => { event.stopPropagation(); onInsertBelow("markdown"); }}><Plus size={12} />{" "}{t("Text")}</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function CellOutput({ output }) {
  if (output.type === "stream") return <pre className={`wb-out-stream ${output.name}`}>{t(output.text)}</pre>;
  if (output.type === "text") return <pre className="wb-out-text">{t(output.text)}</pre>;
  if (output.type === "html") return <div className="wb-out-html" dangerouslySetInnerHTML={{ __html: sanitizeHtml(output.html) }} />;
  if (output.type === "image") return <img className="wb-out-image" alt="Figure" src={`data:image/png;base64,${output.data}`} />;
  if (output.type === "error") {
    return (
      <div className="wb-out-error">
        <strong>{output.ename}</strong>: {output.evalue}
        {output.traceback ? (
          <details>
            <summary>{t("Traceback")}</summary>
            <pre>{output.traceback}</pre>
          </details>
        ) : null}
      </div>
    );
  }
  return null;
}

function KernelBadge({ status }) {
  const label = { idle: "Python idle", loading: "Starting…", ready: status.detail || "Python ready", error: "Python error" }[status.status];
  return (
    <span className={`wb-kernel ${status.status}`} title={t(status.detail)}>
      <i /> {label}
    </span>
  );
}

function NotebookList({ notebooks, currentId, onOpen, onNew, onDelete, onImport }) {
  const input = useRef(null);
  return (
    <div className="wb-nb-section">
      <header>
        <strong>{t("Notebooks")}</strong>
        <IconButton icon={FileUp} label={t("Import .ipynb")} onClick={() => input.current?.click()} />
        <IconButton icon={FilePlus2} label={t("New notebook")} onClick={onNew} />
      </header>
      <input ref={input} type="file" accept=".ipynb,application/json" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onImport(file); }} />
      <div className="wb-nb-list">
        {notebooks.map((item) => (
          <div key={item.id} className={`wb-nb-list-item ${item.id === currentId ? "active" : ""}`}>
            <button type="button" onClick={() => onOpen(item)}>
              <BookOpen size={13} />
              <span>
                <strong>{item.name}</strong>
                <small>{item.cell_count}{" "}{t("cells ·")}{" "}{new Date(item.updated_at).toLocaleDateString()}</small>
              </span>
            </button>
            <IconButton icon={Trash2} label={t("Delete notebook")} size={13} onClick={() => onDelete(item)} />
          </div>
        ))}
        {!notebooks.length ? <p className="wb-muted wb-pad">{t("No saved notebooks yet.")}</p> : null}
      </div>
    </div>
  );
}

function TemplatesPanel({ dataset, onUse, showToast }) {
  const [category, setCategory] = useState("All");
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState(null);
  const items = TEMPLATES.filter(
    (item) =>
      (category === "All" || item.category === category) &&
      `${item.title} ${item.description}`.toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <div className="wb-nb-section">
      <header><strong>{t("Templates")}</strong></header>
      <label className="wb-ins-search">
        <Search size={13} />
        <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("Search templates")} />
      </label>
      <div className="wb-chips">
        {TEMPLATE_CATEGORIES.map((item) => (
          <button key={item} type="button" className={`wb-chip-button ${category === item ? "active" : ""}`} onClick={() => setCategory(item)}>{item}</button>
        ))}
      </div>
      {dataset ? <p className="wb-muted wb-small">{t("Filled in for")}{" "}<code>{dataset.table_name}</code></p> : <p className="wb-muted wb-small">{t("Select a table to fill the templates in.")}</p>}
      <div className="wb-template-list">
        {items.map((item) => {
          const code = fillTemplate(item.code, dataset);
          return (
            <article key={item.id} className="wb-template">
              <div className="wb-template-head">
                <strong>{t(item.title)}</strong>
                <IconButton icon={Copy} label={t("Copy code")} size={13} onClick={() => navigator.clipboard?.writeText(code).then(() => showToast(t("Copied"), "success"))} />
                <button type="button" className="secondary-button small" onClick={() => onUse(code)}><Play size={12} />{" "}{t("Use")}</button>
              </div>
              <p>{t(item.description)}</p>
              {item.requires.length ? <span className="wb-template-req"><Box size={11} /> {item.requires.join(", ")}</span> : null}
              <button type="button" className="wb-link" onClick={() => setOpen(open === item.id ? null : item.id)}>
                <Code2 size={11} /> {open === item.id ? t("Hide code") : t("Show code")}
              </button>
              {open === item.id ? <pre className="wb-template-code">{code}</pre> : null}
            </article>
          );
        })}
      </div>
      <p className="wb-muted wb-small">{TEMPLATES.length}{" "}{t("templates")}</p>
    </div>
  );
}

function TablesPanel({ datasets, onInsert }) {
  return (
    <div className="wb-nb-section">
      <header><strong>{t("Tables")}</strong></header>
      <p className="wb-muted wb-small">{t("Click to load a table into a new cell.")}</p>
      <div className="wb-nb-list">
        {datasets.map((dataset) => {
          const variable = `df_${dataset.table_name.replace(/[^A-Za-z0-9_]/g, "_").toLowerCase()}`.slice(0, 40);
          return (
            <button key={dataset.id} type="button" className="wb-nb-table" onClick={() => onInsert(`${variable} = await load_table(${JSON.stringify(dataset.table_name)})\n${variable}.head()`)}>
              <Database size={13} />
              <span>
                <strong>{dataset.table_name}</strong>
                <small>{dataset.row_count.toLocaleString()}{" "}{t("rows ·")}{" "}{dataset.column_count}{" "}{t("columns")}</small>
              </span>
            </button>
          );
        })}
        {!datasets.length ? <p className="wb-muted wb-pad">{t("Import a table first.")}</p> : null}
      </div>
    </div>
  );
}

function PackagesPanel({ kernel, ready, showToast }) {
  const [name, setName] = useState("");
  const [installed, setInstalled] = useState([]);
  const [busy, setBusy] = useState(false);
  async function install(event) {
    event.preventDefault();
    const packages = name.split(/[\s,]+/).filter(Boolean);
    if (!packages.length) return;
    setBusy(true);
    try {
      await kernel.install(packages);
      setInstalled((current) => [...new Set([...current, ...packages])]);
      setName("");
      showToast(`Installed ${packages.join(", ")}`, "success");
    } catch (problem) {
      showToast(problem.message, "critical");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="wb-nb-section">
      <header><strong>{t("Packages")}</strong></header>
      <form className="wb-nb-install" onSubmit={install}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder={t("seaborn, statsmodels")} disabled={!ready} />
        <button type="submit" className="secondary-button small" disabled={!ready || busy || !name.trim()}>{busy ? <Spinner size={12} /> : t("Install")}</button>
      </form>
      <p className="wb-muted wb-small">{t("Pure-Python packages from PyPI and the scientific stack built for Pyodide can be installed. Packages you import are loaded automatically when available.")}</p>
      <div className="wb-chips">
        {[...PRELOADED, ...installed].map((item) => <span key={item} className="wb-chip"><Box size={11} /> {item}</span>)}
      </div>
    </div>
  );
}

const RUN_HISTORY_LIMIT = 100;
const runsKey = (workspaceId) => `vdagent.notebook.runs.${workspaceId}`;

function loadRuns(workspaceId) {
  try {
    return JSON.parse(window.localStorage.getItem(runsKey(workspaceId)) || "[]");
  } catch {
    return [];
  }
}

function saveRuns(workspaceId, runs) {
  try {
    window.localStorage.setItem(runsKey(workspaceId), JSON.stringify(runs));
  } catch {
    // The run history is a convenience; a full quota must not stop the notebook.
  }
}

/* Every cell run, newest first: what ran, when, how long, and whether it failed.
 * A run can be put back into the notebook as a new cell. */
function RunHistoryPanel({ runs, onInsert, onClear }) {
  const [filter, setFilter] = useState("");
  const shown = runs.filter((run) => run.code.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div className="wb-nb-section">
      <header>
        <strong>{t("Run history")}</strong>
        <IconButton icon={Eraser} label={t("Clear history")} onClick={onClear} disabled={!runs.length} />
      </header>
      {runs.length ? (
        <label className="wb-ins-search">
          <Search size={13} />
          <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("Search past runs")} />
        </label>
      ) : null}
      <div className="wb-history-list">
        {shown.map((run) => (
          <button key={run.id} type="button" className={`wb-history-entry ${run.ok ? "success" : "error"}`} onClick={() => onInsert(run.code)} title={t("Insert as a new cell")}>
            <code>{run.code}</code>
            <span className="wb-history-meta">
              <i className={`wb-status-dot ${run.ok ? "success" : "error"}`} />
              {run.ok ? formatElapsed(run.elapsed) : run.error || "failed"}
              <time>{new Date(run.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
            </span>
          </button>
        ))}
        {!runs.length ? <p className="wb-muted wb-pad">{t("Cells you run appear here.")}</p> : null}
      </div>
    </div>
  );
}

function VariablesPanel({ kernel, ready, cells }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const refresh = useCallback(async () => {
    if (!kernel || !ready) return;
    setLoading(true);
    try {
      setRows(await kernel.variables());
    } finally {
      setLoading(false);
    }
  }, [kernel, ready]);
  const runs = cells.map((cell) => cell.execution_count).join(",");
  useEffect(() => {
    refresh();
  }, [refresh, runs]);
  return (
    <div className="wb-nb-section">
      <header>
        <strong>{t("Variables")}</strong>
        <IconButton icon={RefreshCw} label={t("Refresh")} onClick={refresh} />
      </header>
      {loading && !rows.length ? <Spinner label={t("Reading")} /> : null}
      <div className="wb-var-list">
        {rows.map((row) => (
          <div key={row.name} className="wb-var" title={row.preview}>
            <code>{row.name}</code>
            <span>{row.type}{row.shape ? ` · ${row.shape}` : ""}</span>
          </div>
        ))}
        {!rows.length && !loading ? <p className="wb-muted wb-pad">{ready ? t("Run a cell to create variables.") : t("Python is starting.")}</p> : null}
      </div>
    </div>
  );
}

function appendOutput(outputs, output) {
  const last = outputs[outputs.length - 1];
  if (output.type === "stream" && last?.type === "stream" && last.name === output.name) {
    return [...outputs.slice(0, -1), { ...last, text: last.text + output.text }];
  }
  return [...outputs, output];
}

function cellsForSaving(cells) {
  let budget = MAX_SAVED_OUTPUT_CHARS;
  return cells.map(({ running, elapsed, ...cell }) => {
    const outputs = [];
    for (const output of cell.outputs || []) {
      const size = JSON.stringify(output).length;
      if (size > budget) break;
      budget -= size;
      outputs.push(output);
    }
    return { ...cell, outputs };
  });
}

function formatElapsed(ms) {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}
