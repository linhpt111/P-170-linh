/* The left rail: workspace switcher, import toolbar, and the file tree.
 *
 * The tree is the workspace's table of contents. Folders hold everything the
 * analyst made — imported tables, notebooks, saved queries, profile reports and
 * saved test results — so filing is one gesture whatever the item. Two system
 * groups sit below: Remote Sources (saved database connections, import from
 * them) and Temporary Tables (tables made with SQL or saved from a result). */

import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Cloud,
  Database,
  FileBarChart2,
  FileCode2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  HelpCircle,
  History,
  Info,
  Layers,
  LogOut,
  MoreHorizontal,
  NotebookPen,
  Plus,
  Settings,
  ShieldCheck,
  Sheet,
  Sparkles,
  Table2,
} from "lucide-react";
import { formatBytes, formatCount } from "./useDataTree.js";
import { IconButton, Spinner, useContextMenu } from "./primitives.jsx";
import { Modal } from "../shared/ui.jsx";

const EXPANDED_KEY = "profiling-agent.tree.expanded";
const SOURCE_ICONS = {
  file: FileSpreadsheet,
  sample: FileSpreadsheet,
  url: Globe,
  s3: Cloud,
  gcs: Cloud,
  huggingface: Sparkles,
  google_sheets: Sheet,
  database: Database,
  sql: Table2,
  query: Table2,
};
const ITEM_ICONS = {
  notebook: NotebookPen,
  query: FileCode2,
  report: FileBarChart2,
  artifact: FileText,
};

export function Sidebar({
  collapsed,
  onToggleCollapsed,
  width,
  onResizeStart,
  workspaces,
  activeWorkspace,
  onSwitchWorkspace,
  onCreateWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  folders,
  temporaryTables,
  connections,
  selection,
  onSelect,
  itemMenu,
  folderMenu,
  onImportFiles,
  onImportFolder,
  onNewFolder,
  onOpenImport,
  onOpenConnection,
  importing,
  loading,
  session,
  pendingReviews,
  activePage,
  onOpenPage,
  onLogout,
  onDropFiles,
}) {
  const [expanded, setExpanded] = useState(loadExpanded);
  const [guideOpen, setGuideOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState(null);
  const fileInput = useRef(null);
  const folderInput = useRef(null);
  const menus = useContextMenu();

  useEffect(() => {
    try {
      window.localStorage.setItem(EXPANDED_KEY, JSON.stringify(expanded));
    } catch {
      // Expansion state is a convenience only.
    }
  }, [expanded]);

  useEffect(() => {
    // A newly selected item's folder opens so the selection is visible.
    const owner = folders.find((folder) => folder.items.some((item) => sameItem(item, selection)));
    if (owner && expanded[owner.id] === false) setExpanded((current) => ({ ...current, [owner.id]: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection?.type, selection?.id]);

  const isOpen = (id, fallback = true) => (expanded[id] === undefined ? fallback : expanded[id]);
  const toggle = (id, fallback = true) => setExpanded((current) => ({ ...current, [id]: !isOpen(id, fallback) }));

  if (collapsed) {
    return (
      <aside className="wb-sidebar collapsed" aria-label="Workspace">
        <div className="wb-rail">
          <IconButton icon={ChevronsRight} label="Expand sidebar" onClick={onToggleCollapsed} />
          <IconButton icon={FilePlus2} label="Import files" onClick={() => fileInput.current?.click()} />
          <IconButton icon={Cloud} label="Import from cloud or database" onClick={() => onOpenImport()} />
          <div className="wb-rail-spacer" />
          <IconButton icon={ShieldCheck} label="Review center" badge={pendingReviews} onClick={() => onOpenPage("review")} />
          <IconButton icon={Settings} label="Settings" onClick={() => onOpenPage("settings")} />
          <span className="wb-avatar small" title={session.displayName}>{initials(session.displayName)}</span>
        </div>
        <HiddenInputs fileInput={fileInput} folderInput={folderInput} onImportFiles={onImportFiles} onImportFolder={onImportFolder} />
      </aside>
    );
  }

  return (
    <aside className="wb-sidebar" style={{ width }} aria-label="Workspace">
      <div className="wb-sidebar-head">
        <div className="wb-brand">
          <span className="wb-brand-name">Profiling Agent</span>
        </div>
        <IconButton icon={ChevronsLeft} label="Collapse sidebar" onClick={onToggleCollapsed} />
      </div>

      <button
        type="button"
        className="wb-workspace-switch"
        onClick={(event) =>
          menus.openAt(
            event,
            [
              ...workspaces.map((workspace) => ({
                label: workspace.name,
                icon: workspace.id === activeWorkspace?.id ? Check : Layers,
                active: workspace.id === activeWorkspace?.id,
                onClick: () => onSwitchWorkspace(workspace.id),
              })),
              { divider: true },
              { label: "New workspace", icon: Plus, onClick: onCreateWorkspace },
              activeWorkspace && !activeWorkspace.is_default
                ? { label: "Rename workspace", icon: FileText, onClick: () => onRenameWorkspace(activeWorkspace) }
                : null,
              activeWorkspace && !activeWorkspace.is_default
                ? { label: "Delete workspace", danger: true, icon: MoreHorizontal, onClick: () => onDeleteWorkspace(activeWorkspace) }
                : null,
            ],
            "Workspaces",
          )
        }
      >
        <span className={`wb-workspace-dot ${activeWorkspace?.color || "slate"}`} />
        <span className="wb-workspace-name">{activeWorkspace?.name || "Workspace"}</span>
        <ChevronDown size={14} />
      </button>

      <div className="wb-toolbar" role="toolbar" aria-label="Import and organise">
        <IconButton icon={FilePlus2} label="Import files" onClick={() => fileInput.current?.click()} />
        <IconButton icon={FolderPlus} label="New folder" onClick={onNewFolder} />
        <IconButton icon={FolderInput} label="Import a folder" onClick={() => folderInput.current?.click()} />
        <IconButton icon={Cloud} label="Import from cloud or database" onClick={() => onOpenImport()} />
        <span className="wb-toolbar-spacer" />
        <IconButton icon={Info} label="How the workspace works" onClick={() => setGuideOpen(true)} />
      </div>

      {importing ? (
        <div className="wb-import-progress"><Spinner label={importing} /></div>
      ) : null}

      <nav className="wb-tree" aria-label="Files">
        {loading && !folders.some((folder) => folder.items.length) ? <div className="wb-tree-loading"><Spinner label="Loading" /></div> : null}
        {folders.map((folder) => {
          const open = isOpen(folder.id);
          return (
            <div
              key={folder.id}
              className={`wb-tree-group ${dropTarget === folder.id ? "drop-target" : ""}`}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes("Files") && !event.dataTransfer.types.includes("application/x-wb-item")) return;
                event.preventDefault();
                setDropTarget(folder.id);
              }}
              onDragLeave={() => setDropTarget(null)}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setDropTarget(null);
                onDropFiles(event, folder.id);
              }}
            >
              <div
                className="wb-tree-row folder"
                onClick={() => toggle(folder.id)}
                onContextMenu={(event) => menus.openAt(event, folderMenu(folder), folder.name)}
              >
                {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {open ? <FolderOpen size={15} /> : <Folder size={15} />}
                <span className="wb-tree-label">{folder.name}</span>
                {folder.is_default ? <span className="wb-tree-tag">Draft</span> : null}
                <button
                  type="button"
                  className="wb-tree-more"
                  aria-label={`${folder.name} actions`}
                  onClick={(event) => menus.openAt(event, folderMenu(folder), folder.name)}
                >
                  <MoreHorizontal size={14} />
                </button>
              </div>
              {open ? (
                <div className="wb-tree-children">
                  {folder.items.length ? (
                    folder.items.map((item) => (
                      <TreeItem
                        key={`${item.type}-${item.id}`}
                        item={item}
                        selected={sameItem(item, selection)}
                        onSelect={onSelect}
                        onMenu={(event) => menus.openAt(event, itemMenu(item), item.name)}
                      />
                    ))
                  ) : (
                    <div className="wb-tree-empty">Empty — drop files here</div>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}

        <div className="wb-tree-group">
          <div className="wb-tree-row folder system" onClick={() => toggle("remote", false)}>
            {isOpen("remote", false) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <Database size={15} />
            <span className="wb-tree-label">Remote Sources</span>
            <span className="wb-tree-count">{connections.length || ""}</span>
          </div>
          {isOpen("remote", false) ? (
            <div className="wb-tree-children">
              {connections.map((connection) => (
                <div
                  key={connection.id}
                  className="wb-tree-row item"
                  onClick={() => onOpenConnection(connection)}
                  title={`${connection.type} · ${connection.host}/${connection.database}`}
                >
                  <Database size={14} />
                  <span className="wb-tree-label">{connection.name}</span>
                  <span className="wb-tree-meta">{connection.type}</span>
                </div>
              ))}
              <button type="button" className="wb-tree-add" onClick={() => onOpenImport("database")}>
                <Plus size={13} /> Connect a database
              </button>
            </div>
          ) : null}
        </div>

        <div className="wb-tree-group">
          <div className="wb-tree-row folder system" onClick={() => toggle("temporary", true)}>
            {isOpen("temporary", true) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <Table2 size={15} />
            <span className="wb-tree-label">Temporary Tables</span>
            <span className="wb-tree-count">{temporaryTables.length || ""}</span>
          </div>
          {isOpen("temporary", true) ? (
            <div className="wb-tree-children">
              {temporaryTables.length ? (
                temporaryTables.map((item) => (
                  <TreeItem
                    key={item.id}
                    item={item}
                    selected={sameItem(item, selection)}
                    onSelect={onSelect}
                    onMenu={(event) => menus.openAt(event, itemMenu(item), item.name)}
                  />
                ))
              ) : (
                <div className="wb-tree-empty">Tables created with SQL appear here</div>
              )}
            </div>
          ) : null}
        </div>
      </nav>

      <div className="wb-sidebar-foot">
        <button type="button" className={`wb-foot-link ${activePage === "review" ? "active" : ""}`} onClick={() => onOpenPage("review")}>
          <ShieldCheck size={15} /> Review center
          {pendingReviews ? <span className="wb-foot-badge">{pendingReviews}</span> : null}
        </button>
        <button type="button" className={`wb-foot-link ${activePage === "history" ? "active" : ""}`} onClick={() => onOpenPage("history")}>
          <History size={15} /> History
        </button>
        <button type="button" className={`wb-foot-link ${activePage === "settings" ? "active" : ""}`} onClick={() => onOpenPage("settings")}>
          <Settings size={15} /> Settings
        </button>
        <button
          type="button"
          className="wb-user"
          onClick={(event) =>
            menus.openAt(event, [
              { label: "Settings", icon: Settings, onClick: () => onOpenPage("settings") },
              { label: "Workspace guide", icon: HelpCircle, onClick: () => setGuideOpen(true) },
              { divider: true },
              { label: "Sign out", icon: LogOut, danger: true, onClick: onLogout },
            ])
          }
        >
          <span className="wb-avatar">{initials(session.displayName)}</span>
          <span className="wb-user-text">
            <strong>{session.displayName}</strong>
            <span>{session.roleLabel || session.role}</span>
          </span>
          <ChevronDown size={14} />
        </button>
      </div>

      <div className="wb-sidebar-resizer" onMouseDown={onResizeStart} role="separator" aria-orientation="vertical" aria-label="Resize sidebar" />
      <HiddenInputs fileInput={fileInput} folderInput={folderInput} onImportFiles={onImportFiles} onImportFolder={onImportFolder} />
      {menus.element}
      {guideOpen ? <WorkspaceGuide onClose={() => setGuideOpen(false)} /> : null}
    </aside>
  );
}

function TreeItem({ item, selected, onSelect, onMenu }) {
  const Icon = item.type === "dataset" ? SOURCE_ICONS[item.data.source_type] || FileSpreadsheet : ITEM_ICONS[item.type] || FileText;
  return (
    <div
      className={`wb-tree-row item ${selected ? "selected" : ""} ${item.type}`}
      onClick={() => onSelect(item)}
      onContextMenu={onMenu}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData("application/x-wb-item", JSON.stringify({ type: item.type, id: item.id }));
        event.dataTransfer.effectAllowed = "move";
      }}
      title={item.title || item.name}
      role="treeitem"
      aria-selected={selected}
      tabIndex={0}
      onKeyDown={(event) => event.key === "Enter" && onSelect(item)}
    >
      <Icon size={14} />
      <span className="wb-tree-label">{item.name}</span>
      {item.meta ? <span className="wb-tree-meta">{item.meta}</span> : null}
      <button type="button" className="wb-tree-more" aria-label={`${item.name} actions`} onClick={onMenu}>
        <MoreHorizontal size={14} />
      </button>
    </div>
  );
}

function HiddenInputs({ fileInput, folderInput, onImportFiles, onImportFolder }) {
  return (
    <>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        accept=".csv,.tsv,.txt,.json,.jsonl,.ndjson,.parquet,.xlsx,.gz"
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = "";
          if (files.length) onImportFiles(files);
        }}
      />
      <input
        ref={folderInput}
        type="file"
        hidden
        multiple
        webkitdirectory=""
        directory=""
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = "";
          if (files.length) onImportFolder(files);
        }}
      />
    </>
  );
}

function WorkspaceGuide({ onClose }) {
  const rows = [
    [FilePlus2, "Import files", "CSV, TSV, JSON, Parquet or Excel. Each file or sheet becomes a table you can query."],
    [FolderPlus, "New folder", "Organise tables, notebooks, queries and reports. Drag items between folders."],
    [FolderInput, "Import a folder", "Every supported file in a folder from your computer, in a folder of its own."],
    [Cloud, "Remote sources", "Public URLs, Amazon S3, Cloud Storage, HuggingFace, Google Sheets and saved databases."],
    [BookOpen, "Views", "Preview the rows, write SQL, analyse in a Python notebook, or run a governed profile."],
    [FlaskConical, "Assistant", "Ask questions in words; it answers with SQL it has actually run on your tables."],
  ];
  return (
    <Modal title="Workspace guide" onClose={onClose} size="default">
      <div className="wb-guide">
        {rows.map(([Icon, title, text]) => (
          <div key={title} className="wb-guide-row">
            <span className="wb-guide-icon"><Icon size={16} /></span>
            <div>
              <strong>{title}</strong>
              <p>{text}</p>
            </div>
          </div>
        ))}
        <p className="wb-guide-tip">
          Tip: drop files anywhere on the window to import them into the selected folder. Press <kbd className="wb-kbd">Ctrl K</kbd> to open the assistant.
        </p>
      </div>
    </Modal>
  );
}

export function sameItem(item, selection) {
  return Boolean(item && selection && item.type === selection.type && item.id === selection.id);
}

export function datasetMeta(dataset) {
  if (dataset.size_bytes) return formatBytes(dataset.size_bytes);
  return `${formatCount(dataset.row_count)} rows`;
}

function initials(name = "") {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "A"
  );
}

function loadExpanded() {
  try {
    return JSON.parse(window.localStorage.getItem(EXPANDED_KEY) || "{}");
  } catch {
    return {};
  }
}
