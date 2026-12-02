/* Breadcrumb, view switcher and the per-view actions above the canvas. */

import React from "react";
import { BarChart3, ChevronRight, Code2, Eye, FileBarChart2, MessageSquare, NotebookPen, Search, ShieldCheck } from "lucide-react";
import { IconButton, MOD_KEY } from "./primitives.jsx";

export const VIEW_MODES = [
  { id: "preview", label: "Preview", icon: Eye, description: "Browse the rows of the selected table" },
  { id: "query", label: "SQL", icon: Code2, description: "Write and run SQL across your tables" },
  { id: "notebook", label: "Notebook", icon: NotebookPen, description: "Analyse in Python with pandas and matplotlib" },
  { id: "profile", label: "Profile", icon: FileBarChart2, description: "Run a governed profile and read its report" },
];

export function TopBar({
  crumbs,
  viewMode,
  onViewModeChange,
  showModes,
  inspectorOpen,
  onToggleInspector,
  searchOpen,
  onToggleSearch,
  assistantOpen,
  onToggleAssistant,
  pendingReviews,
  onOpenReview,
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
              {index ? <ChevronRight size={13} className="wb-crumb-sep" /> : null}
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
              <mode.icon size={15} />
              <span>{mode.label}</span>
            </button>
          ))}
        </div>
      ) : <div />}

      <div className="wb-topbar-actions">
        {showModes && viewMode === "preview" ? (
          <>
            <IconButton icon={BarChart3} label="Inspector" active={inspectorOpen} onClick={onToggleInspector} />
            <IconButton icon={Search} label="Search rows" active={searchOpen} onClick={onToggleSearch} kbd={`${MOD_KEY} F`} />
          </>
        ) : null}
        <IconButton icon={ShieldCheck} label="Review center" badge={pendingReviews} onClick={onOpenReview} />
        <button
          type="button"
          className={`wb-assistant-toggle ${assistantOpen ? "active" : ""}`}
          onClick={onToggleAssistant}
          title={`Assistant (${MOD_KEY} K)`}
          aria-pressed={assistantOpen}
          aria-label="Assistant"
        >
          <MessageSquare size={14} />
          <span>Assistant</span>
          <kbd className="wb-kbd">{MOD_KEY} K</kbd>
        </button>
      </div>
    </header>
  );
}
