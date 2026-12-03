/* Breadcrumb, view switcher and the per-view actions above the canvas. */

import React from "react";
import { BarChart3, ChevronRight, ClipboardCheck, Code2, Eye, NotebookPen, Search } from "lucide-react";
import { IconButton, MOD_KEY } from "./primitives.jsx";

export const VIEW_MODES = [
  { id: "preview", label: "Preview", icon: Eye, description: "Browse the rows of the selected table" },
  { id: "query", label: "SQL", icon: Code2, description: "Write and run SQL across your tables" },
  { id: "notebook", label: "Notebook", icon: NotebookPen, description: "Analyse in Python with pandas and matplotlib" },
];

export function TopBar({
  crumbs,
  viewMode,
  onViewModeChange,
  showModes,
  tableActions = true,
  statsOpen,
  onToggleStats,
  inspectorOpen,
  onToggleInspector,
  searchOpen,
  onToggleSearch,
  assistantOpen,
  onToggleAssistant,
  title,
}) {
  return (
    <header className="wb-topbar">
      <nav className="wb-crumbs" aria-label="Location">
        {title ? (
          <span className="wb-crumb current">{title}</span>
        ) : (
          crumbs.map((crumb, index) => (
            <React.Fragment key={`${crumb}-${index}`}>
              {index ? <ChevronRight size={12} className="wb-crumb-sep" /> : null}
              <span className={`wb-crumb ${index === crumbs.length - 1 ? "current" : ""}`} title={crumb}>{crumb}</span>
            </React.Fragment>
          ))
        )}
      </nav>

      {showModes ? (
        <div className="wb-modes" role="tablist" aria-label="View">
          {VIEW_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              role="tab"
              aria-selected={viewMode === mode.id}
              aria-label={mode.label}
              className={`wb-mode ${viewMode === mode.id ? "active" : ""}`}
              onClick={() => onViewModeChange(mode.id)}
              title={mode.description}
            >
              <mode.icon size={14} />
              <span>{mode.label}</span>
            </button>
          ))}
        </div>
      ) : <div />}

      <div className="wb-topbar-actions">
        {showModes && tableActions && viewMode === "preview" ? (
          <>
            <IconButton
              icon={BarChart3}
              label={statsOpen ? "Hide stats" : "Show stats"}
              active={statsOpen}
              onClick={onToggleStats}
            />
            <IconButton icon={Search} label="Search rows" active={searchOpen} onClick={onToggleSearch} kbd={`${MOD_KEY} F`} />
            <IconButton icon={ClipboardCheck} label="Inspector" active={inspectorOpen} onClick={onToggleInspector} />
          </>
        ) : null}
        <button
          type="button"
          className={`wb-assistant-toggle ${assistantOpen ? "active" : ""}`}
          onClick={onToggleAssistant}
          title={`Assistant (${MOD_KEY} K)`}
          aria-pressed={assistantOpen}
          aria-label="Assistant"
        >
          <kbd className="wb-kbd">{MOD_KEY === "⌘" ? "⌘K" : `${MOD_KEY} K`}</kbd>
        </button>
      </div>
    </header>
  );
}
