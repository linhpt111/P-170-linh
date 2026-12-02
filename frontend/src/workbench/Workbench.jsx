/* The workbench: one screen for the whole product.
 *
 *   sidebar (files)  |  breadcrumb · Preview / SQL / Notebook / Profile · actions  |  assistant
 *                    |  the selected view                                        |
 *
 * Everything an analyst makes lives in the file tree of a workspace. Selecting a
 * table makes it the context of every view and of the assistant; the views stay
 * mounted once opened, so switching back never loses an editor, a notebook
 * kernel or a half-configured profile. */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Code2,
  Download,
  Eye,
  FileBarChart2,
  FileDown,
  FileText,
  FolderInput,
  FolderPlus,
  MessageSquare,
  NotebookPen,
  Pencil,
  Play,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { Toast } from "../shared/components.jsx";
import { useAsyncTask } from "../hooks/useAsyncTask.js";
import { useToast } from "../hooks/useToast.js";
import { listConnections, requestJson } from "../services/api.js";
import {
  datasetExportUrl,
  deleteDataset,
  deleteNotebook,
  deleteSavedQuery,
  fetchNotebook,
  saveNotebook,
  saveQuery,
  updateDataset,
} from "../services/dataApi.js";
import { useWorkspaces } from "../workspaces/useWorkspaces.js";
import { SaveToFolderDialog } from "../workspaces/SaveToFolderDialog.jsx";
import { SavedTestDialog } from "../workspaces/SavedTestDialog.jsx";
import { DataPreview } from "../preview/DataPreview.jsx";
import { defaultQueryFor } from "../sql/sqlText.js";
import { AssistantPanel } from "../assistant/AssistantPanel.jsx";
import { EmptyWorkspace } from "./EmptyWorkspace.jsx";
import { ImportDialog } from "./ImportDialog.jsx";
import { Sidebar, datasetMeta, sameItem } from "./Sidebar.jsx";
import { TopBar } from "./TopBar.jsx";
import { Spinner, useConfirm, usePrompt, useResizer } from "./primitives.jsx";
import { useDataTree } from "./useDataTree.js";
import { useGovernance } from "./useGovernance.js";
import { usePreferences } from "./usePreferences.js";
import { useReportChat } from "./useReportChat.js";
import { useReports } from "./useReports.js";
import { useUserProfile } from "./useUserProfile.js";

/* The heavy views (CodeMirror, Pyodide glue, the profiling flow and report)
   load the first time they are opened, so signing in only fetches the shell. */
const named = (loader, name) => lazy(() => loader().then((module) => ({ default: module[name] })));
const SqlWorkspace = named(() => import("../sql/SqlWorkspace.jsx"), "SqlWorkspace");
const NotebookWorkspace = named(() => import("../notebook/NotebookWorkspace.jsx"), "NotebookWorkspace");
const ProfileWorkspace = named(() => import("../profile/ProfileWorkspace.jsx"), "ProfileWorkspace");
const SettingsView = named(() => import("../settings/SettingsView.jsx"), "SettingsView");
const ReviewCenterView = named(() => import("../review/ReviewCenterView.jsx"), "ReviewCenterView");
const HistoryView = named(() => import("../history/HistoryView.jsx"), "HistoryView");

const UI_KEY = "profiling-agent.workbench";

/* One boundary per lazy view: a shared one would unmount every open view
   (and the notebook's Python kernel with it) while another view loads. */
function Lazy({ children }) {
  return <Suspense fallback={<div className="wb-view-loading"><Spinner label="Loading" /></div>}>{children}</Suspense>;
}
const TEMPORARY_SOURCES = new Set(["sql", "query"]);
const SUPPORTED_FILE = /\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx|gz)$/i;

export function Workbench({ session, onLogout }) {
  const userId = session.id;
  const stored = useRef(loadUi()).current;
  const { preferences, update: updatePreferences, updateAi } = usePreferences();
  const apiBase = preferences.apiBase;
  const { toast, showToast } = useToast();
  const { loading, runTask } = useAsyncTask(showToast);
  const prompt = usePrompt();
  const confirm = useConfirm();

  const [page, setPage] = useState(null);
  const [settingsSection, setSettingsSection] = useState("profile");
  const [selection, setSelection] = useState(stored.selection || null);
  const [contextDatasetId, setContextDatasetId] = useState(stored.contextDatasetId || null);
  const [viewMode, setViewMode] = useState(stored.viewMode || "preview");
  const [visitedModes, setVisitedModes] = useState({ [stored.viewMode || "preview"]: true });
  const [profileTab, setProfileTab] = useState("profile");
  // On a narrow screen the assistant covers the canvas, so it starts closed there.
  const [assistantOpen, setAssistantOpen] = useState(stored.assistantOpen ?? window.innerWidth >= 1100);
  const [assistantWidth, setAssistantWidth] = useState(stored.assistantWidth || 420);
  const [inspectorOpen, setInspectorOpen] = useState(Boolean(stored.inspectorOpen));
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(stored.sidebarCollapsed ?? window.innerWidth < 900);
  const [sidebarWidth, setSidebarWidth] = useState(stored.sidebarWidth || 280);
  const [importDialog, setImportDialog] = useState(null);
  const [connections, setConnections] = useState([]);
  const [sqlCommand, setSqlCommand] = useState(null);
  const [notebookCommand, setNotebookCommand] = useState(null);
  const [assistantPrompt, setAssistantPrompt] = useState(null);
  const [selectedNotebookId, setSelectedNotebookId] = useState(stored.selection?.type === "notebook" ? stored.selection.id : null);
  const [savedQuery, setSavedQuery] = useState(null);
  const [globalDrag, setGlobalDrag] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const ws = useWorkspaces({
    apiBase,
    userId,
    runTask,
    showToast,
    initial: { activeWorkspaceId: stored.workspaceId, openWorkspaceId: stored.workspaceId },
  });
  const workspaceId = ws.activeWorkspaceId;
  const data = useDataTree({ apiBase, userId, workspaceId, showToast });
  const reports = useReports({ apiBase, userId, runTask });
  const governance = useGovernance({
    apiBase,
    userId,
    runTask,
    showToast,
    runId: reports.displayResult?.agent_run?.run_id,
    poll: page === "review" || (viewMode === "profile" && profileTab === "report"),
  });
  const reportChat = useReportChat({ apiBase, userId });
  const profile = useUserProfile({ apiBase, userId, runTask, showToast });

  /* ---- persistence and loading ------------------------------------------- */

  useEffect(() => {
    saveUi({
      workspaceId,
      selection,
      contextDatasetId,
      viewMode,
      assistantOpen,
      assistantWidth,
      inspectorOpen,
      sidebarCollapsed,
      sidebarWidth,
    });
  }, [workspaceId, selection, contextDatasetId, viewMode, assistantOpen, assistantWidth, inspectorOpen, sidebarCollapsed, sidebarWidth]);

  useEffect(() => {
    ws.loadWorkspaces();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, userId]);

  useEffect(() => {
    if (workspaceId && ws.openWorkspaceId !== workspaceId) ws.openWorkspace(workspaceId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  const reloadConnections = useCallback(async () => {
    try {
      setConnections((await listConnections(apiBase, userId)) || []);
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

  const detail = ws.detail?.id === workspaceId ? ws.detail : null;
  const folders = useMemo(() => {
    const list = detail?.folders?.length
      ? detail.folders
      : [{ id: `fld-${workspaceId}`, workspace_id: workspaceId, name: "General", is_default: true }];
    return list;
  }, [detail, workspaceId]);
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
    (detail?.reports || []).forEach((report) =>
      byFolder[homeOf(report.folder_id)]?.push({
        type: "report",
        id: report.run_id,
        name: report.source_name,
        meta: report.critical_count ? `${report.critical_count} critical` : "report",
        title: `Profile report · ${new Date(report.created_at).toLocaleString()}`,
        data: report,
      }),
    );
    (detail?.artifacts || []).forEach((artifact) =>
      byFolder[homeOf(artifact.folder_id)]?.push({
        type: "artifact",
        id: artifact.id,
        name: artifact.name,
        meta: artifact.kind === "pdf_report" ? "PDF" : "test",
        data: artifact,
      }),
    );
    return {
      folders: folders.map((folder) => ({ ...folder, items: byFolder[folder.id] || [] })),
      temporary,
    };
  }, [folders, data.datasets, data.notebooks, data.savedQueries, detail, homeOf]);

  const activeDataset = data.datasets.find((dataset) => dataset.id === contextDatasetId) || null;
  const selectedFolder = useMemo(() => {
    const owner = tree.folders.find((folder) => folder.items.some((item) => sameItem(item, selection)));
    return owner || tree.folders.find((folder) => folder.is_default) || tree.folders[0];
  }, [tree, selection]);
  const workspaceReports = useMemo(() => reports.profileReports.filter((item) => item.workspace_id === workspaceId), [reports.profileReports, workspaceId]);
  const activeWorkspace = ws.workspaces.find((item) => item.id === workspaceId) || null;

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

  async function openReport(runId) {
    const report = await reports.openStoredReport(runId);
    if (!report) return;
    setPage(null);
    setViewMode("profile");
    setProfileTab("report");
    setSelection({ type: "report", id: runId });
    governance.refresh(report.agent_run?.run_id);
  }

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
      if (viewMode === "profile" && profileTab === "report") setProfileTab("profile");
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
      return;
    }
    if (item.type === "report") {
      openReport(item.id);
      return;
    }
    if (item.type === "artifact") {
      if (item.data.kind === "pdf_report") ws.downloadArtifact(item.data);
      else ws.openArtifact(item.data);
    }
  }

  function switchWorkspace(id) {
    closeOverlayRail();
    setSelection(null);
    setContextDatasetId(null);
    setSelectedNotebookId(null);
    setSavedQuery(null);
    ws.openWorkspace(id);
  }

  /* ---- importing ------------------------------------------------------------ */

  async function uploadInto(files, folderId) {
    const supported = files.filter((file) => SUPPORTED_FILE.test(file.name));
    if (!supported.length) {
      showToast("None of these files can be imported. Use CSV, TSV, JSON, Parquet or Excel.", "warning");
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
    if (viewMode === "notebook" || viewMode === "profile") return;
    setViewMode("preview");
  }

  async function importFolder(files) {
    const top = (files[0]?.webkitRelativePath || "").split("/")[0] || "Imported folder";
    const supported = files.filter((file) => SUPPORTED_FILE.test(file.name));
    if (!supported.length) {
      showToast(`"${top}" has no CSV, JSON, Parquet or Excel files.`, "warning");
      return;
    }
    let folder;
    try {
      folder = await requestJson(`${apiBase}/workspaces/${workspaceId}/folders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: top }),
      });
    } catch (problem) {
      showToast(problem.message, "critical");
      return;
    }
    await ws.loadDetail(workspaceId);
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
      } else if (item.type === "report") {
        await ws.moveReportToFolder(item.data, folderId);
      } else {
        showToast("Saved results stay in the folder they were saved to.", "info");
      }
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  async function renameItem(item) {
    const name = await prompt.ask({ title: `Rename ${item.type === "dataset" ? "table" : item.type}`, label: "Name", initial: item.name, confirm: "Rename" });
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
    const what = { dataset: "table", notebook: "notebook", query: "saved query", artifact: "saved result" }[item.type];
    if (item.type === "artifact") {
      await ws.deleteArtifact(item.data);
      return;
    }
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
        { label: "Preview", icon: Eye, onClick: () => { selectItem(item); setViewMode("preview"); } },
        { label: "Query with SQL", icon: Code2, onClick: () => { selectItem(item); openSql(defaultQueryFor(dataset), true); } },
        { label: "Open in a notebook", icon: NotebookPen, onClick: () => { selectItem(item); openNotebookCode(`df = await load_table(${JSON.stringify(dataset.table_name)})\ndf.head()`); } },
        { label: "Profile", icon: FileBarChart2, onClick: () => { selectItem(item); setViewMode("profile"); setProfileTab("profile"); } },
        { label: "Ask the assistant", icon: MessageSquare, onClick: () => { selectItem(item); askAssistant(`Give me an overview of ${dataset.table_name}: its size, its columns and anything unusual.`); } },
        { divider: true },
        { label: "Rename", icon: Pencil, onClick: () => renameItem(item) },
        ...moveTargets(item),
        { label: "Download CSV", icon: Download, onClick: () => window.open(datasetExportUrl(apiBase, dataset.id, { userId, format: "csv" }), "_blank", "noopener") },
        { label: "Download Parquet", icon: Download, onClick: () => window.open(datasetExportUrl(apiBase, dataset.id, { userId, format: "parquet" }), "_blank", "noopener") },
        { label: "Download Excel", icon: Download, onClick: () => window.open(datasetExportUrl(apiBase, dataset.id, { userId, format: "xlsx" }), "_blank", "noopener") },
        { divider: true },
        { label: "Delete", icon: Trash2, danger: true, onClick: () => deleteItem(item) },
      ];
    }
    if (item.type === "notebook" || item.type === "query") {
      return [
        { label: "Open", icon: item.type === "notebook" ? NotebookPen : Code2, onClick: () => selectItem(item) },
        item.type === "query" ? { label: "Run", icon: Play, onClick: () => { setSelection({ type: "query", id: item.id }); openSql(item.data.sql, true); } } : null,
        { label: "Rename", icon: Pencil, onClick: () => renameItem(item) },
        ...moveTargets(item),
        { divider: true },
        { label: "Delete", icon: Trash2, danger: true, onClick: () => deleteItem(item) },
      ];
    }
    if (item.type === "report") {
      return [
        { label: "Open report", icon: FileBarChart2, onClick: () => openReport(item.id) },
        { label: "Ask the report agent", icon: MessageSquare, onClick: async () => { await openReport(item.id); setAssistantOpen(true); setAssistantPrompt({ text: "", agent: "report", nonce: Date.now() }); } },
        { label: "Export PDF to folder", icon: FileDown, onClick: () => ws.exportReportPdf(item.data) },
        ...moveTargets(item),
      ];
    }
    return [
      { label: item.data.kind === "pdf_report" ? "Download PDF" : "Open", icon: item.data.kind === "pdf_report" ? Download : FileText, onClick: () => selectItem(item) },
      { label: "Download", icon: Download, onClick: () => ws.downloadArtifact(item.data) },
      { divider: true },
      { label: "Delete", icon: Trash2, danger: true, onClick: () => deleteItem(item) },
    ];
  }

  function folderMenu(folder) {
    return [
      { label: "Import data here", icon: UploadCloud, onClick: () => setImportDialog({ provider: "url", folderId: folder.id }) },
      { label: "New notebook here", icon: NotebookPen, onClick: () => newNotebookIn(folder) },
      folder.is_default ? null : { divider: true },
      folder.is_default ? null : { label: "Rename folder", icon: Pencil, onClick: () => renameFolder(folder) },
      folder.is_default ? null : { label: "Delete folder", icon: Trash2, danger: true, onClick: () => ws.deleteFolder(folder) },
    ];
  }

  async function newFolder() {
    const name = await prompt.ask({ title: "New folder", label: "Folder name", initial: "", confirm: "Create", placeholder: "e.g. Q3 sales" });
    if (name) await ws.createFolder(name);
  }

  async function renameFolder(folder) {
    const name = await prompt.ask({ title: "Rename folder", label: "Folder name", initial: folder.name, confirm: "Rename" });
    if (!name || name === folder.name) return;
    await runTask("Renaming folder", async () => {
      await requestJson(`${apiBase}/folders/${folder.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      await ws.loadDetail(workspaceId);
    }, false);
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

  async function createWorkspace() {
    const name = await prompt.ask({ title: "New workspace", label: "Name", confirm: "Create", placeholder: "e.g. Customer analytics" });
    if (!name) return;
    await ws.createWorkspace({ name, description: "", color: "blue" });
  }

  async function renameWorkspace(workspace) {
    const name = await prompt.ask({ title: "Rename workspace", label: "Name", initial: workspace.name, confirm: "Rename" });
    if (name && name !== workspace.name) await ws.updateWorkspace(workspace.id, { name, description: workspace.description, color: workspace.color });
  }

  /* ---- profiling --------------------------------------------------------------- */

  function handleProfileComplete(collection) {
    const first = reports.handleProfileComplete(collection);
    if (!first) return;
    setProfileTab("report");
    ws.loadDetail(workspaceId);
    governance.refresh(first.agent_run?.run_id);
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

  const resizeSidebar = useResizer({ value: sidebarWidth, onChange: setSidebarWidth, min: 220, max: 460 });

  /* ---- render ------------------------------------------------------------------- */

  const crumbs = [activeWorkspace?.name || "Workspace"];
  const selectedItem = [...tree.folders.flatMap((folder) => folder.items), ...tree.temporary].find((item) => sameItem(item, selection));
  if (viewMode === "preview" || viewMode === "profile") {
    const shown = viewMode === "profile" && profileTab === "report" && reports.displayResult
      ? { name: reports.displayResult.source?.name || "Report" }
      : activeDataset;
    if (shown) {
      const owner = tree.temporary.some((item) => item.id === activeDataset?.id) ? "Temporary Tables" : selectedFolder?.name;
      if (owner) crumbs.push(owner);
      crumbs.push(shown.name);
    }
  } else if (selectedItem && (selectedItem.type === "notebook" || selectedItem.type === "query")) {
    crumbs.push(selectedFolder?.name, selectedItem.name);
  } else {
    crumbs.push(viewMode === "query" ? "SQL" : "Notebook");
  }

  const pageTitle = { settings: "Settings", review: "Review center", history: "History" }[page];

  return (
    <div className={`wb-shell ${assistantOpen ? "with-assistant" : ""}`}>
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
        width={sidebarWidth}
        onResizeStart={resizeSidebar}
        workspaces={ws.workspaces}
        activeWorkspace={activeWorkspace}
        onSwitchWorkspace={switchWorkspace}
        onCreateWorkspace={createWorkspace}
        onRenameWorkspace={renameWorkspace}
        onDeleteWorkspace={(workspace) => ws.deleteWorkspace(workspace)}
        folders={tree.folders}
        temporaryTables={tree.temporary}
        connections={connections}
        selection={selection}
        onSelect={selectItem}
        itemMenu={itemMenu}
        folderMenu={folderMenu}
        onImportFiles={(files) => uploadInto(files, selectedFolder?.id)}
        onImportFolder={importFolder}
        onNewFolder={newFolder}
        onOpenImport={(provider = "url") => setImportDialog({ provider, folderId: selectedFolder?.id })}
        onOpenConnection={(connection) => setImportDialog({ provider: "database", folderId: selectedFolder?.id, connection })}
        importing={data.importing}
        loading={data.loading || ws.detailLoading}
        session={session}
        pendingReviews={governance.pendingCount}
        activePage={page}
        onOpenPage={(next) => {
          closeOverlayRail();
          setPage(next);
        }}
        onLogout={onLogout}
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
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((value) => !value)}
          searchOpen={searchOpen}
          onToggleSearch={() => setSearchOpen((value) => !value)}
          assistantOpen={assistantOpen}
          onToggleAssistant={() => setAssistantOpen((value) => !value)}
          pendingReviews={governance.pendingCount}
          onOpenReview={() => setPage("review")}
        />

        <div className="wb-canvas">
          {page ? (
            <div className="wb-page">
              <button type="button" className="wb-back" onClick={() => setPage(null)}><ArrowLeft size={14} /> Back to workspace</button>
              {page === "settings" ? (
                <Lazy>
                  <SettingsView
                    apiBase={apiBase}
                    setApiBase={(value) => updatePreferences({ apiBase: value })}
                    userWorkspace={profile.userWorkspace}
                    updateUserWorkspace={profile.updateUserWorkspace}
                    userRules={profile.userRules}
                    knowledgeDocs={profile.knowledgeDocs}
                    preferences={preferences}
                    onUpdatePreferences={updatePreferences}
                    onUpdateAi={updateAi}
                    initialSection={settingsSection}
                  />
                </Lazy>
              ) : null}
              {page === "review" ? (
                <Lazy>
                  <ReviewCenterView hitlRecords={governance.hitlRecords} agentRuns={governance.agentRuns} decideHitl={governance.decideHitl} />
                </Lazy>
              ) : null}
              {page === "history" ? (
                <Lazy>
                  <HistoryView
                    history={reports.history}
                    profileReports={workspaceReports}
                    conversations={reportChat.conversations}
                    agentRuns={governance.agentRuns}
                    openStoredReport={(runId) => openReport(runId)}
                    selectConversation={reportChat.selectConversation}
                    setActiveView={(view) => {
                      if (view === "agent") {
                        setAssistantOpen(true);
                        setAssistantPrompt({ text: "", agent: "report", nonce: Date.now() });
                      }
                    }}
                  />
                </Lazy>
              ) : null}
            </div>
          ) : null}

          <div className="wb-view" hidden={Boolean(page) || viewMode !== "preview"}>
            {activeDataset ? (
              <DataPreview
                key={activeDataset.id}
                apiBase={apiBase}
                userId={userId}
                dataset={activeDataset}
                pageSize={preferences.previewPageSize}
                onPageSizeChange={(size) => updatePreferences({ previewPageSize: size })}
                searchOpen={searchOpen}
                onCloseSearch={() => setSearchOpen(false)}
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
            ) : (
              <EmptyWorkspace
                apiBase={apiBase}
                hasTables={data.datasets.length > 0}
                importing={data.importing}
                folderName={selectedFolder?.name}
                onFiles={(files) => uploadInto(files, selectedFolder?.id)}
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

          {visitedModes.profile ? (
            <div className="wb-view scroll" hidden={Boolean(page) || viewMode !== "profile"}>
              <Lazy>
                <ProfileWorkspace
                  key={workspaceId}
                  apiBase={apiBase}
                  userId={userId}
                  workspaceId={workspaceId}
                  dataset={activeDataset}
                  tab={profileTab}
                  onTabChange={setProfileTab}
                  reports={reports}
                  governance={governance}
                  workspaceReports={workspaceReports}
                  runTask={runTask}
                  showToast={showToast}
                  loading={loading}
                  onProfileComplete={handleProfileComplete}
                  knowledgeDocs={profile.knowledgeDocs}
                  uploadKnowledgeDocs={profile.uploadKnowledgeDocs}
                  onSaveTestResult={(result) => ws.setSavingReport({ kind: "statistical_test", result })}
                  onOpenReport={openReport}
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
          report={viewMode === "profile" && profileTab === "report" ? reports.displayResult : null}
          reportChat={reportChat}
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
          onImported={(created) => {
            setImportDialog(null);
            focusDataset(created[0]);
          }}
          onClose={() => setImportDialog(null)}
        />
      ) : null}

      {globalDrag ? (
        <div className="wb-drop-overlay" aria-hidden="true">
          <div>
            <FolderPlus size={28} />
            <strong>Drop to import</strong>
            <span>into {selectedFolder?.name || "Draft"}</span>
          </div>
        </div>
      ) : null}

      {ws.savingReport?.kind === "statistical_test" ? (
        <SaveToFolderDialog
          title="Save statistical test"
          itemName={ws.savingReport.result?.source_name || "Test result"}
          workspaces={ws.workspaces}
          initialWorkspaceId={workspaceId}
          loadFolders={ws.loadFolders}
          onClose={() => ws.setSavingReport(null)}
          onSave={async ({ workspaceId: target, folderId }) => {
            await ws.saveTestResultToFolder({
              workspaceId: target,
              folderId,
              name: `${ws.savingReport.result?.test_type || "Statistical test"} - ${ws.savingReport.result?.source_name || "result"}`,
              result: ws.savingReport.result,
            });
            ws.setSavingReport(null);
            ws.loadDetail(workspaceId);
          }}
        />
      ) : null}
      {ws.viewedArtifact ? <SavedTestDialog artifact={ws.viewedArtifact} onClose={() => ws.setViewedArtifact(null)} /> : null}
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
