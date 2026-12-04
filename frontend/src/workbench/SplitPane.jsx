/* The second half of the split view: another table beside the selected one,
 * with its own paging, sorting and search. */

import React from "react";
import { Table2, X } from "lucide-react";
import { IconButton } from "./primitives.jsx";
import { t } from "../i18n/index.js";

export function SplitPane({ datasets, exclude, selectedId, onSelect, onClose, render }) {
  const choices = datasets.filter((dataset) => dataset.id !== exclude);
  const dataset = choices.find((item) => item.id === selectedId) || choices[0] || null;
  return (
    <div className="wb-split-pane second" aria-label={t("Second table")}>
      <header className="wb-split-head">
        <Table2 size={14} />
        <select value={dataset?.id || ""} onChange={(event) => onSelect(event.target.value)} aria-label={t("Table shown on the right")} disabled={!choices.length}>
          {choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <span className="wb-pane-spacer" />
        <IconButton icon={X} label={t("Close split view")} size={14} onClick={onClose} />
      </header>
      {dataset ? render(dataset) : <p className="wb-muted wb-pad">{t("Import a second table to compare it with this one.")}</p>}
    </div>
  );
}
