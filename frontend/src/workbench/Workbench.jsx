/* The workbench: one screen for the whole product.
 *
 *   sidebar (files)  |  breadcrumb · Preview / SQL / Notebook · actions  |  assistant
 *                    |  the selected view                               |
 *
 * Everything an analyst makes lives in one file tree. Selecting a table makes
 * it the context of every view and of the assistant; the views stay mounted
 * once opened, so switching back never loses an editor or a notebook kernel.
 * There is no sign-in: the workbench is a single local analyst's workspace. */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Code2,
  Database,
  Download,
  Eye,
  FolderInput,
  FolderPlus,
  MessageSquare,
  NotebookPen,
  Pencil,
  Play,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { Toast } from "../shared/ui.jsx";
import { useToast } from "../hooks/useToast.js";
import { deleteConnection, listConnections } from "../services/api.js";
import {
  deleteDataset,
  downloadDataset,
  deleteNotebook,
  deleteSavedQuery,
  fetchNotebook,
  saveNotebook,
  saveQuery,
  storageIsPersistent,
  updateDataset,
} from "../services/dataApi.js";
import { DataPreview } from "../preview/DataPreview.jsx";
import { defaultQueryFor } from "../sql/sqlText.js";
import { AssistantPanel } from "../assistant/AssistantPanel.jsx";
import { EmptyWorkspace } from "./EmptyWorkspace.jsx";
import { engineLabel, useEngineStatus } from "./useEngineStatus.js";
import { ImportDialog } from "./ImportDialog.jsx";
import { Sidebar, datasetMeta, folderLabel, sameItem } from "./Sidebar.jsx";
import { SplitPane } from "./SplitPane.jsx";
import { WelcomeTour, hasSeenTour } from "./WelcomeTour.jsx";
import { TopBar } from "./TopBar.jsx";
import { Spinner, useConfirm, usePrompt, useResizer } from "./primitives.jsx";
import { useDataTree } from "./useDataTree.js";
import { DEFAULT_WORKSPACE_ID, useFolders } from "./useFolders.js";
import { usePreferences } from "./usePreferences.js";
import { setLanguage, t } from "../i18n/index.js";

/* The heavy views (CodeMirror, Pyodide glue) load the first time they are
   opened, so the first paint only fetches the shell. */
const named = (loader, name) => lazy(() => loader().then((module) => ({ default: module[name] })));
const SqlWorkspace = named(() => import("../sql/SqlWorkspace.jsx"), "SqlWorkspace");
const NotebookWorkspace = named(() => import("../notebook/NotebookWorkspace.jsx"), "NotebookWorkspace");
const SettingsView = named(() => import("../settings/SettingsView.jsx"), "SettingsView");

const UI_KEY = "vdagent.layout";
// Bumped when the default panel widths change, so old saved widths are dropped.
const LAYOUT_VERSION = 2;
/* Tables, notebooks and queries are kept per user id; this local build has one. */
const USER_ID = "da_analyst";

/* One boundary per lazy view: a shared one would unmount every open view
   (and the notebook's Python kernel with it) while another view loads. */
function Lazy({ children }) {
  return <Suspense fallback={<div className="wb-view-loading"><Spinner label={t("Loading")} /></div>}>{children}</Suspense>;
}
const TEMPORARY_SOURCES = new Set(["sql", "query"]);
const VIEW_IDS = new Set(["preview", "query", "notebook"]);
const SUPPORTED_FILE = /\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx|gz)$/i;

export function Workbench() {
  const userId = USER_ID;
  const workspaceId = DEFAULT_WORKSPACE_ID;
  const stored = useRef(loadUi()).current;
  const { preferences, update: updatePreferences, updateAi } = usePreferences();
  // Components read the language through t() as they render.
  setLanguage(preferences.language);
  const apiBase = preferences.apiBase;
  const { toast, showToast } = useToast();
  const prompt = usePrompt();
  const confirm = useConfirm();

  const [page, setPage] = useState(null);
  const [settingsSection, setSettingsSection] = useState("ai");
  const [selection, setSelection] = useState(stored.selection || null);
  const [contextDatasetId, setContextDatasetId] = useState(stored.contextDatasetId || null);
  const [viewMode, setViewMode] = useState(VIEW_IDS.has(stored.viewMode) ? stored.viewMode : "preview");
  const [visitedModes, setVisitedModes] = useState({ [viewMode]: true });
  // On a narrow screen the assistant covers the canvas, so it starts closed there.
  const [assistantOpen, setAssistantOpen] = useState(stored.assistantOpen ?? window.innerWidth >= 1100);
  // Panel widths saved before the current layout used other defaults; drop them.
  const storedWidths = stored.layout === LAYOUT_VERSION ? stored : {};
  const [assistantWidth, setAssistantWidth] = useState(storedWidths.assistantWidth || 400);
  const [statsOpen, setStatsOpen] = useState(Boolean(stored.statsOpen));
  const [splitOpen, setSplitOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => !hasSeenTour());
  const [splitDatasetId, setSplitDatasetId] = useState(null);
  const [memoryOnly, setMemoryOnly] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(Boolean(stored.inspectorOpen));
  const engine = useEngineStatus();

  useEffect(() => {
    // Asked again after the engine restarts: the new one may have fallen back to memory.
    if (engine.state !== "ready") return undefined;
    let live = true;
    storageIsPersistent()
      .then((persistent) => live && setMemoryOnly(!persistent))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [engine.state]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(stored.sidebarCollapsed ?? window.innerWidth < 900);
  const [sidebarWidth, setSidebarWidth] = useState(storedWidths.sidebarWidth || 232);
  const [importDialog, setImportDialog] = useState(null);
  const [connections, setConnections] = useState([]);
  const [sqlCommand, setSqlCommand] = useState(null);
  const [notebookCommand, setNotebookCommand] = useState(null);
  const [assistantPrompt, setAssistantPrompt] = useState(null);
  const [selectedNotebookId, setSelectedNotebookId] = useState(stored.selection?.type === "notebook" ? stored.selection.id : null);
  const [savedQuery, setSavedQuery] = useState(null);
  const [globalDrag, setGlobalDrag] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const folderTree = useFolders({ apiBase, showToast });
  const data = useDataTree({ apiBase, userId, workspaceId, showToast });
  // An import started before the engine is up waits for it; say so rather than look stuck.
  const importingLabel = data.importing && engine.state === "starting" ? `${data.importing} · ${engineLabel(engine)}` : data.importing;

  /* ---- persistence and loading ------------------------------------------- */

  useEffect(() => {
    saveUi({
      layout: LAYOUT_VERSION,
      selection,
      contextDatasetId,
      viewMode,
      assistantOpen,
      assistantWidth,
      statsOpen,
      inspectorOpen,
      sidebarCollapsed,
      sidebarWidth,
    });
  }, [selection, contextDatasetId, viewMode, assistantOpen, assistantWidth, statsOpen, inspectorOpen, sidebarCollapsed, sidebarWidth]);

  const reloadConnections = useCallback(async () => {
    try {
      const list = await listConnections(apiBase, userId);
      setConnections(Array.isArray(list) ? list : []);
    } catch {
      setConnections([]);
    }
  }, [apiBase, userId]);

  useEffect(() => {
    reloadConnections();
  }, [reloadConnections]);

  useEffect(() => {
    setVisitedModes((current) => (current[viewMode] ? current : { ...current, [viewMode]: true }));
  }, [viewMode]);

  /* ---- the tree ------------------------------------------------------------- */

  const folders = folderTree.folders;
  const defaultFolderId = folders.find((folder) => folder.is_default)?.id || folders[0]?.id;
  const folderIds = useMemo(() => new Set(folders.map((folder) => folder.id)), [folders]);
  const homeOf = useCallback((folderId) => (folderId && folderIds.has(folderId) ? folderId : defaultFolderId), [folderIds, defaultFolderId]);

  const tree = useMemo(() => {
    const byFolder = Object.fromEntries(folders.map((folder) => [folder.id, []]));
    const temporary = [];
    data.datasets.forEach((dataset) => {
      const item = {
        type: "dataset",
        id: dataset.id,
        name: dataset.name,
        meta: datasetMeta(dataset),
        title: `${dataset.table_name} · ${dataset.row_count.toLocaleString()} rows · ${dataset.source_label}`,
        data: dataset,
      };
      if (!dataset.folder_id && TEMPORARY_SOURCES.has(dataset.source_type)) temporary.push(item);
      else byFolder[homeOf(dataset.folder_id)]?.push(item);
    });
    data.notebooks.forEach((notebook) =>
      byFolder[homeOf(notebook.folder_id)]?.push({ type: "notebook", id: notebook.id, name: notebook.name, meta: `${notebook.cell_count} cells`, data: notebook }),
    );
    data.savedQueries.forEach((query) =>
      byFolder[homeOf(query.folder_id)]?.push({ type: "query", id: query.id, name: query.name, meta: "SQL", title: query.sql, data: query }),
    );
    return {
      folders: folders.map((folder) => ({ ...folder, items: byFolder[folder.id] || [] })),
      temporary,
    };
  }, [folders, data.datasets, data.notebooks, data.savedQueries, homeOf]);

  const activeDataset = data.datasets.find((dataset) => dataset.id === contextDatasetId) || null;
  const selectedFolder = useMemo(() => {
    const owner = tree.folders.find((folder) => folder.items.some((item) => sameItem(item, selection)));
    return owner || tree.folders.find((folder) => folder.is_default) || tree.folders[0];
  }, [tree, selection]);

  /* ---- navigation -------------------------------------------------------- */

  const openSql = useCallback((sql, run = false) => {
    setPage(null);
    setViewMode("query");
    setSqlCommand({ sql, run, nonce: Date.now() });
  }, []);

  const openNotebookCode = useCallback((code, run = true) => {
    setPage(null);
    setViewMode("notebook");
    setNotebookCommand({ code, run, nonce: Date.now() });
  }, []);

  const askAssistant = useCallback((text, options = {}) => {
    setAssistantOpen(true);
    setAssistantPrompt({ text, send: options.send !== false, agent: options.agent, nonce: Date.now() });
  }, []);

  /* On a narrow screen the open sidebar overlays the canvas; picking something
     from it should reveal what was picked. */
  function closeOverlayRail() {
    if (window.innerWidth < 860) setSidebarCollapsed(true);
  }

  function selectItem(item) {
    setPage(null);
    closeOverlayRail();
    if (item.type === "dataset") {
      setSelection({ type: "dataset", id: item.id });
      setContextDatasetId(item.id);
      if (viewMode === "notebook") setViewMode("preview");
      return;
    }
    if (item.type === "notebook") {
      setSelection({ type: "notebook", id: item.id });
      setSelectedNotebookId(item.id);
      setViewMode("notebook");
      return;
    }
    if (item.type === "query") {
      setSelection({ type: "query", id: item.id });
      setSavedQuery({ ...item.data, nonce: Date.now() });
      setViewMode("query");
    }
  }

  /* ---- importing ------------------------------------------------------------ */

  async function uploadInto(files, folderId) {
    const supported = files.filter((file) => SUPPORTED_FILE.test(file.name));
    if (!supported.length) {
      showToast(t("None of these files can be imported. Use CSV, TSV, JSON, Parquet or Excel."), "warning");
      return;
    }
    const created = await data.uploadFiles(supported, folderId === defaultFolderId ? null : folderId);
    if (created.length) focusDataset(created[0]);
  }

  function focusDataset(dataset) {
    closeOverlayRail();
    setSelection({ type: "dataset", id: dataset.id });
    setContextDatasetId(dataset.id);
    setPage(null);
    if (viewMode === "notebook") return;
    setViewMode("preview");
  }

  async function importFolder(files) {
    const top = (files[0]?.webkitRelativePath || "").split("/")[0] || "Imported folder";
    const supported = files.filter((file) => SUPPORTED_FILE.test(file.name));
    if (!supported.length) {
      showToast(`"${top}" has no CSV, JSON, Parquet or Excel files.`, "warning");
      return;
    }
    // Importing the same folder again adds to the folder already there.
    const folder = folders.find((item) => item.name.toLowerCase() === top.toLowerCase()) || (await folderTree.create(top));
    if (!folder) return;
    const created = await data.uploadFiles(supported, folder.id);
    if (created.length) focusDataset(created[0]);
  }

  async function handleDrop(event, folderId) {
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length) {
      await uploadInto(files, folderId);
      return;
    }
    const raw = event.dataTransfer?.getData("application/x-wb-item");
    if (!raw) return;
    const { type, id } = JSON.parse(raw);
    const item = [...tree.folders.flatMap((folder) => folder.items), ...tree.temporary].find((entry) => entry.type === type && entry.id === id);
    if (item) await moveItem(item, folderId);
  }

  /* ---- item actions ------------------------------------------------------------ */

  async function moveItem(item, folderId) {
    const target = folderId === defaultFolderId ? null : folderId;
    try {
      if (item.type === "dataset") {
        await updateDataset(apiBase, item.id, { user_id: userId, folder_id: target ?? (TEMPORARY_SOURCES.has(item.data.source_type) ? defaultFolderId : null) });
        await data.reload();
      } else if (item.type === "notebook") {
        const notebook = await fetchNotebook(apiBase, item.id, userId);
        await saveNotebook(apiBase, { id: item.id, user_id: userId, workspace_id: workspaceId, folder_id: target, name: notebook.name, cells: notebook.cells });
        await data.reload();
      } else if (item.type === "query") {
        await saveQuery(apiBase, { id: item.id, user_id: userId, workspace_id: workspaceId, folder_id: target, name: item.data.name, sql: item.data.sql });
        await data.reload();
      }
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  async function renameItem(item) {
    const name = await prompt.ask({ title: `Rename ${item.type === "dataset" ? "table" : item.type}`, label: t("Name"), initial: item.name, confirm: t("Rename") });
    if (!name || name === item.name) return;
    try {
      if (item.type === "dataset") {
        const updated = await updateDataset(apiBase, item.id, { user_id: userId, name });
        showToast(updated.table_name !== item.data.table_name ? `Renamed. Query it as ${updated.table_name}.` : "Renamed", "success");
      } else if (item.type === "notebook") {
        const notebook = await fetchNotebook(apiBase, item.id, userId);
        await saveNotebook(apiBase, { id: item.id, user_id: userId, workspace_id: workspaceId, folder_id: notebook.folder_id, name, cells: notebook.cells });
      } else if (item.type === "query") {
        await saveQuery(apiBase, { id: item.id, user_id: userId, workspace_id: workspaceId, folder_id: item.data.folder_id, name, sql: item.data.sql });
      }
      await data.reload();
      setRefreshKey((value) => value + 1);
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  async function deleteItem(item) {
    const what = { dataset: "table", notebook: "notebook", query: "saved query" }[item.type];
    const ok = await confirm.confirm({
      title: `Delete ${what} "${item.name}"?`,
      message: item.type === "dataset" ? "The table and its rows are removed from this workspace. Queries that use it will stop working." : "This cannot be undone.",
    });
    if (!ok) return;
    try {
      if (item.type === "dataset") await deleteDataset(apiBase, item.id, userId);
      if (item.type === "notebook") await deleteNotebook(apiBase, item.id, userId);
      if (item.type === "query") await deleteSavedQuery(apiBase, item.id, userId);
      if (sameItem(item, selection)) setSelection(null);
      if (item.id === contextDatasetId) setContextDatasetId(null);
      if (item.id === selectedNotebookId) setSelectedNotebookId(null);
      await data.reload();
      showToast(`Deleted "${item.name}"`, "success");
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  function moveTargets(item) {
    return tree.folders
      .filter((folder) => folder.id !== homeOf(item.data?.folder_id) || (item.type === "dataset" && !item.data.folder_id && TEMPORARY_SOURCES.has(item.data.source_type)))
      .map((folder) => ({ label: `Move to ${folder.name}`, icon: FolderInput, onClick: () => moveItem(item, folder.id) }));
  }

  function itemMenu(item) {
    if (item.type === "dataset") {
      const dataset = item.data;
      return [
        { label: t("Preview"), icon: Eye, onClick: () => { selectItem(item); setViewMode("preview"); } },
        { label: t("Query with SQL"), icon: Code2, onClick: () => { selectItem(item); openSql(defaultQueryFor(dataset), true); } },
        { label: t("Open in a notebook"), icon: NotebookPen, onClick: () => { selectItem(item); openNotebookCode(`df = await load_table(${JSON.stringify(dataset.table_name)})\ndf.head()`); } },
        { label: t("Ask the assistant"), icon: MessageSquare, onClick: () => { selectItem(item); askAssistant(`Give me an overview of ${dataset.table_name}: its size, its columns and anything unusual.`); } },
        { divider: true },
        { label: t("Rename"), icon: Pencil, onClick: () => renameItem(item) },
        ...moveTargets(item),
        { label: t("Download CSV"), icon: Download, onClick: () => downloadDataset(dataset.id, "csv").catch((problem) => showToast(problem.message, "critical")) },
        { label: t("Download Parquet"), icon: Download, onClick: () => downloadDataset(dataset.id, "parquet").catch((problem) => showToast(problem.message, "critical")) },
        { label: t("Download Excel"), icon: Download, onClick: () => downloadDataset(dataset.id, "xlsx").catch((problem) => showToast(problem.message, "critical")) },
        { divider: true },
        { label: t("Delete"), icon: Trash2, danger: true, onClick: () => deleteItem(item) },
      ];
    }
    return [
      { label: t("Open"), icon: item.type === "notebook" ? NotebookPen : Code2, onClick: () => selectItem(item) },
      item.type === "query" ? { label: t("Run"), icon: Play, onClick: () => { setSelection({ type: "query", id: item.id }); openSql(item.data.sql, true); } } : null,
      { label: t("Rename"), icon: Pencil, onClick: () => renameItem(item) },
      ...moveTargets(item),
      { divider: true },
      { label: t("Delete"), icon: Trash2, danger: true, onClick: () => deleteItem(item) },
    ];
  }

  function connectionMenu(connection) {
    return [
      { label: t("Import a table"), icon: Database, onClick: () => setImportDialog({ provider: "database", folderId: selectedFolder?.id, connection }) },
      { divider: true },
      { label: t("Remove connection"), icon: Trash2, danger: true, onClick: () => removeConnection(connection) },
    ];
  }

  async function removeConnection(connection) {
    const ok = await confirm.confirm({
      title: `Remove connection "${connection.name}"?`,
      message: t("Tables already imported from it stay in the workspace."),
    });
    if (!ok) return;
    try {
      await deleteConnection(apiBase, connection.id, userId);
      await reloadConnections();
      showToast(`Removed "${connection.name}"`, "success");
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  function folderMenu(folder) {
    return [
      { label: t("Import data here"), icon: UploadCloud, onClick: () => setImportDialog({ provider: "url", folderId: folder.id }) },
      { label: t("New notebook here"), icon: NotebookPen, onClick: () => newNotebookIn(folder) },
      folder.is_default ? null : { divider: true },
      folder.is_default ? null : { label: t("Rename folder"), icon: Pencil, onClick: () => renameFolder(folder) },
      folder.is_default ? null : { label: t("Delete folder"), icon: Trash2, danger: true, onClick: () => removeFolder(folder) },
    ];
  }

  async function newFolder() {
    const name = await prompt.ask({ title: t("New folder"), label: t("Folder name"), initial: "", confirm: t("Create"), placeholder: t("e.g. Q3 sales") });
    if (name) await folderTree.create(name);
  }

  async function removeFolder(folder) {
    const count = tree.folders.find((item) => item.id === folder.id)?.items.length || 0;
    const ok = await confirm.confirm({
      title: `Delete folder "${folder.name}"?`,
      message: count ? `Its ${count} item(s) move to the Draft folder.` : "The folder is empty.",
    });
    if (ok) await folderTree.remove(folder);
  }

  async function renameFolder(folder) {
    const name = await prompt.ask({ title: t("Rename folder"), label: t("Folder name"), initial: folder.name, confirm: t("Rename") });
    if (!name || name === folder.name) return;
    await folderTree.rename(folder, name);
  }

  async function newNotebookIn(folder) {
    try {
      const saved = await saveNotebook(apiBase, {
        user_id: userId,
        workspace_id: workspaceId,
        folder_id: folder.is_default ? null : folder.id,
        name: "Untitled notebook",
        cells: [
          { id: `c${Date.now()}`, type: "code", source: activeDataset ? `df = await load_table(${JSON.stringify(activeDataset.table_name)})\ndf.head()` : "tables()", outputs: [] },
        ],
      });
      await data.reload();
      selectItem({ type: "notebook", id: saved.id, name: saved.name, data: saved });
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  /* ---- shortcuts and drag-and-drop ---------------------------------------------- */

  useEffect(() => {
    const onKey = (event) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setAssistantOpen((value) => !value);
      }
      if (mod && event.key.toLowerCase() === "f" && viewMode === "preview" && activeDataset && !page) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewMode, activeDataset, page]);

  useEffect(() => {
    let depth = 0;
    const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
    const enter = (event) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setGlobalDrag(true);
    };
    const leave = (event) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setGlobalDrag(false);
    };
    const over = (event) => hasFiles(event) && event.preventDefault();
    const drop = (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setGlobalDrag(false);
      const files = Array.from(event.dataTransfer.files || []);
      if (files.length) uploadInto(files, selectedFolder?.id);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  });

  const resizeSidebar = useResizer({ value: sidebarWidth, onChange: setSidebarWidth, min: 200, max: 460 });

  /* ---- render ------------------------------------------------------------------- */

  // Folder › item, whatever the view: the table being worked on stays in sight.
  const crumbs = [];
  const selectedItem = [...tree.folders.flatMap((folder) => folder.items), ...tree.temporary].find((item) => sameItem(item, selection));
  if (viewMode !== "preview" && selectedItem && (selectedItem.type === "notebook" || selectedItem.type === "query")) {
    crumbs.push(folderLabel(selectedFolder), selectedItem.name);
  } else if (activeDataset) {
    const owner = tree.temporary.some((item) => item.id === activeDataset.id) ? t("Temporary Tables") : folderLabel(selectedFolder);
    if (owner) crumbs.push(owner);
    crumbs.push(activeDataset.name);
  } else {
    crumbs.push(folderLabel(selectedFolder) || t("Workspace"));
  }

  const pageTitle = page === "settings" ? "Settings" : null;

  return (
    <div className={`wb-shell ${assistantOpen ? "with-assistant" : ""}`}>
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
        width={sidebarWidth}
        onResizeStart={resizeSidebar}
        folders={tree.folders}
        temporaryTables={tree.temporary}
        connections={connections}
        selection={selection}
        onSelect={selectItem}
        itemMenu={itemMenu}
        folderMenu={folderMenu}
        connectionMenu={connectionMenu}
        onImportFiles={(files) => uploadInto(files, selectedFolder?.id)}
        onImportFolder={importFolder}
        onNewFolder={newFolder}
        onOpenImport={(provider = "url") => {
          closeOverlayRail();
          setImportDialog({ provider, folderId: selectedFolder?.id });
        }}
        onOpenConnection={(connection) => {
          closeOverlayRail();
          setImportDialog({ provider: "database", folderId: selectedFolder?.id, connection });
        }}
        importing={importingLabel}
        engine={engine}
        memoryOnly={memoryOnly}
        language={preferences.language}
        theme={preferences.theme}
        onUpdatePreferences={updatePreferences}
        loading={data.loading || folderTree.loading}
        activePage={page}
        onOpenPage={(next) => {
          closeOverlayRail();
          setPage(next);
        }}
        onDropFiles={handleDrop}
      />

      <main className="wb-main">
        <TopBar
          crumbs={crumbs}
          title={pageTitle}
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            setPage(null);
            setViewMode(mode);
          }}
          showModes={!page}
          tableActions={Boolean(activeDataset)}
          statsOpen={statsOpen}
          onToggleStats={() => setStatsOpen((value) => !value)}
          splitOpen={splitOpen}
          onToggleSplit={() => setSplitOpen((value) => !value)}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((value) => !value)}
          searchOpen={searchOpen}
          onToggleSearch={() => setSearchOpen((value) => !value)}
          assistantOpen={assistantOpen}
          onToggleAssistant={() => setAssistantOpen((value) => !value)}
        />

        <div className="wb-canvas">
          {page ? (
            <div className="wb-page">
              <button type="button" className="wb-back" onClick={() => setPage(null)}><ArrowLeft size={14} />{" "}{t("Back to workspace")}</button>
              {page === "settings" ? (
                <Lazy>
                  <SettingsView
                    apiBase={apiBase}
                    setApiBase={(value) => updatePreferences({ apiBase: value })}
                    userId={userId}
                    connections={connections}
                    onConnectionsChanged={reloadConnections}
                    preferences={preferences}
                    onUpdatePreferences={updatePreferences}
                    onUpdateAi={updateAi}
                    showToast={showToast}
                    initialSection={settingsSection}
                  />
                </Lazy>
              ) : null}
            </div>
          ) : null}

          <div className="wb-view" hidden={Boolean(page) || viewMode !== "preview"}>
            {activeDataset ? (
              <div className={`wb-split ${splitOpen ? "on" : ""}`}>
                <div className="wb-split-pane">
                  <DataPreview
                    key={activeDataset.id}
                    apiBase={apiBase}
                    userId={userId}
                    dataset={activeDataset}
                    pageSize={preferences.previewPageSize}
                    onPageSizeChange={(size) => updatePreferences({ previewPageSize: size })}
                    searchOpen={searchOpen}
                    onCloseSearch={() => setSearchOpen(false)}
                    statsOpen={statsOpen}
                    inspectorOpen={inspectorOpen}
                    onCloseInspector={() => setInspectorOpen(false)}
                    onOpenSql={openSql}
                    onAskAssistant={askAssistant}
                    showToast={showToast}
                    refreshKey={`${refreshKey}:${activeDataset.updated_at}`}
                    onTableChanged={async () => {
                      await data.reload();
                      setRefreshKey((value) => value + 1);
                    }}
                  />
                </div>
                {splitOpen ? (
                  <SplitPane
                    datasets={data.datasets}
                    exclude={activeDataset.id}
                    selectedId={splitDatasetId}
                    onSelect={setSplitDatasetId}
                    onClose={() => setSplitOpen(false)}
                    render={(dataset) => (
                      <DataPreview
                        key={`split-${dataset.id}`}
                        apiBase={apiBase}
                        userId={userId}
                        dataset={dataset}
                        pageSize={preferences.previewPageSize}
                        onPageSizeChange={(size) => updatePreferences({ previewPageSize: size })}
                        statsOpen={statsOpen}
                        onOpenSql={openSql}
                        onAskAssistant={askAssistant}
                        showToast={showToast}
                        refreshKey={`${refreshKey}:${dataset.updated_at}`}
                        onTableChanged={async () => {
                          await data.reload();
                          setRefreshKey((value) => value + 1);
                        }}
                      />
                    )}
                  />
                ) : null}
              </div>
            ) : (
              <EmptyWorkspace
                apiBase={apiBase}
                hasTables={data.datasets.length > 0}
                importing={importingLabel}
                folderName={folderLabel(selectedFolder)}
                onFiles={(files) => uploadInto(files, selectedFolder?.id)}
                onFolder={importFolder}
                onTour={() => setTourOpen(true)}
                onOpenImport={(provider) => setImportDialog({ provider, folderId: selectedFolder?.id })}
                onImportSample={async (sampleId) => {
                  const created = await data.importFromSample(sampleId, selectedFolder?.id === defaultFolderId ? null : selectedFolder?.id);
                  if (created.length) focusDataset(created[0]);
                }}
              />
            )}
          </div>

          {visitedModes.query ? (
            <div className="wb-view" hidden={Boolean(page) || viewMode !== "query"}>
              <Lazy>
                <SqlWorkspace
                  key={workspaceId}
                  apiBase={apiBase}
                  userId={userId}
                  workspaceId={workspaceId}
                  folderId={selectedFolder?.is_default ? null : selectedFolder?.id}
                  datasets={data.datasets}
                  activeDataset={activeDataset}
                  connections={connections}
                  savedQuery={savedQuery}
                  command={sqlCommand}
                  onTablesChanged={data.reload}
                  onSavedQuery={(saved, isNew) => {
                    data.reload();
                    if (isNew) setSelection({ type: "query", id: saved.id });
                  }}
                  onAskAssistant={(text) => askAssistant(text)}
                  showToast={showToast}
                />
              </Lazy>
            </div>
          ) : null}

          {visitedModes.notebook ? (
            <div className="wb-view" hidden={Boolean(page) || viewMode !== "notebook"}>
              <Lazy>
                <NotebookWorkspace
                  key={workspaceId}
                  apiBase={apiBase}
                  userId={userId}
                  workspaceId={workspaceId}
                  folderId={selectedFolder?.is_default ? null : selectedFolder?.id}
                  datasets={data.datasets}
                  activeDataset={activeDataset}
                  notebooks={data.notebooks}
                  selectedNotebookId={selectedNotebookId}
                  command={notebookCommand}
                  onSaved={(saved, isNew) => {
                    data.reload();
                    if (isNew) {
                      setSelection({ type: "notebook", id: saved.id });
                      setSelectedNotebookId(saved.id);
                    }
                  }}
                  onDeleted={() => data.reload()}
                  onOpenNotebook={(id) => {
                    setSelectedNotebookId(id);
                    setSelection(id ? { type: "notebook", id } : null);
                  }}
                  onTablesChanged={data.reload}
                  onAskAssistant={(text) => askAssistant(text)}
                  showToast={showToast}
                />
              </Lazy>
            </div>
          ) : null}

        </div>
      </main>

      {assistantOpen ? (
        <AssistantPanel
          apiBase={apiBase}
          userId={userId}
          workspaceId={workspaceId}
          datasets={data.datasets}
          activeDataset={activeDataset}
          aiPreferences={preferences.ai}
          onUpdateAi={updateAi}
          pendingPrompt={assistantPrompt}
          onOpenSql={openSql}
          onOpenNotebook={(code) => openNotebookCode(code)}
          onOpenSettings={() => {
            setSettingsSection("ai");
            setPage("settings");
          }}
          onClose={() => setAssistantOpen(false)}
          showToast={showToast}
          width={assistantWidth}
          onWidthChange={setAssistantWidth}
        />
      ) : null}

      {importDialog ? (
        <ImportDialog
          apiBase={apiBase}
          userId={userId}
          workspaceId={workspaceId}
          folderId={importDialog.folderId === defaultFolderId ? null : importDialog.folderId}
          folderName={tree.folders.find((folder) => folder.id === importDialog.folderId)?.name}
          initialProvider={importDialog.provider}
          initialConnection={importDialog.connection}
          connections={connections}
          onReloadConnections={reloadConnections}
          importFromRemote={data.importFromRemote}
          importFromSample={data.importFromSample}
          runImport={data.runImport}
          importing={data.importing}
          onImported={async (created) => {
            setImportDialog(null);
            // A database import can make folders (one per schema): show them.
            await folderTree.reload();
            focusDataset(created[0]);
          }}
          onClose={() => setImportDialog(null)}
        />
      ) : null}

      {globalDrag ? (
        <div className="wb-drop-overlay" aria-hidden="true">
          <div>
            <FolderPlus size={28} />
            <strong>{t("Drop to import")}</strong>
            <span>{t("into")}{" "}{folderLabel(selectedFolder) || t("Draft")}</span>
          </div>
        </div>
      ) : null}

      {tourOpen ? <WelcomeTour onClose={() => setTourOpen(false)} /> : null}
      {prompt.element}
      {confirm.element}
      {toast ? <Toast toast={toast} /> : null}
    </div>
  );
}

function loadUi() {
  try {
    return JSON.parse(window.localStorage.getItem(UI_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveUi(state) {
  try {
    window.localStorage.setItem(UI_KEY, JSON.stringify(state));
  } catch {
    // Layout memory is a convenience only.
  }
}
