/* Tables and columns of the workspace; clicking inserts the name at the cursor. */

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search, Table2 } from "lucide-react";
import { KIND_ICONS } from "../preview/ColumnHeader.jsx";
import { quoteIdent } from "./sqlText.js";
import { t } from "../i18n/index.js";

export function SchemaBrowser({ datasets, activeDatasetId, onInsert, onQueryTable }) {
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState(() => (activeDatasetId ? { [activeDatasetId]: true } : {}));
  const visible = useMemo(() => {
    const term = filter.toLowerCase();
    if (!term) return datasets;
    return datasets.filter(
      (dataset) =>
        dataset.table_name.toLowerCase().includes(term) || dataset.columns.some((column) => column.name.toLowerCase().includes(term)),
    );
  }, [datasets, filter]);

  return (
    <div className="wb-schema">
      <label className="wb-schema-search">
        <Search size={13} />
        <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("Find a table or column")} />
      </label>
      <div className="wb-schema-list">
        {visible.map((dataset) => {
          const expanded = Boolean(open[dataset.id] || filter);
          return (
            <div key={dataset.id} className={`wb-schema-table ${dataset.id === activeDatasetId ? "active" : ""}`}>
              <div className="wb-schema-row">
                <button type="button" className="wb-schema-toggle" onClick={() => setOpen((current) => ({ ...current, [dataset.id]: !expanded }))} aria-label={expanded ? t("Collapse") : t("Expand")}>
                  {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
                <button
                  type="button"
                  className="wb-schema-name"
                  onClick={() => onInsert(dataset.sql_name || quoteIdent(dataset.table_name))}
                  onDoubleClick={() => onQueryTable(dataset)}
                  title={`${dataset.table_name}${dataset.row_count === null || dataset.row_count === undefined ? "" : ` · ${dataset.row_count.toLocaleString()} rows`} — click to insert, double-click to query`}
                >
                  <Table2 size={13} />
                  <span>{dataset.table_name}</span>
                </button>
              </div>
              {expanded ? (
                <div className="wb-schema-columns">
                  {dataset.columns.map((column) => {
                    const Icon = KIND_ICONS[column.kind] || KIND_ICONS.other;
                    return (
                      <button key={column.name} type="button" className="wb-schema-column" onClick={() => onInsert(quoteIdent(column.name))} title={column.type}>
                        <Icon size={11} />
                        <span>{column.name}</span>
                        <em>{column.type.toLowerCase()}</em>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
        {!visible.length ? <p className="wb-muted wb-pad">{datasets.length ? t("Nothing matches.") : t("Import a table to query it.")}</p> : null}
      </div>
    </div>
  );
}
