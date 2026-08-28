/* Choose the columns to profile.
 *
 * One screen for every source type: a file, an Excel sheet, a database table and
 * a query all arrive here as a list of columns with types, so the analyst learns
 * one interaction rather than two.
 *
 * Sensitive columns are flagged inline. Seeing that a column is PII while
 * deciding whether to profile it is the point — the decision and the warning
 * belong on the same row.
 */

import React, { useMemo, useState } from "react";
import { Columns3, Search, ShieldAlert, Table2 } from "lucide-react";
import { Badge, DataTable, EmptyState, Panel, StatStrip } from "../../shared/ui.jsx";
import { piiTypeLabel } from "../piiLabels.js";

export function ColumnsStep({
  sources = [],
  activeSourceIndex = 0,
  onSelectSource,
  selectedColumnsFor,
  onToggleColumn,
  onSetColumns,
  piiByColumn = {},
  previewRows = [],
  onContinue,
}) {
  const [search, setSearch] = useState("");
  const source = sources[activeSourceIndex] || null;
  const columns = source?.columns || [];
  const selected = useMemo(
    () => new Set(selectedColumnsFor(source?.name, columns.map((column) => column.name))),
    [columns, selectedColumnsFor, source?.name],
  );

  const visible = useMemo(
    () =>
      columns.filter((column) =>
        `${column.name} ${column.data_type}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [columns, search],
  );

  const sensitiveCount = columns.filter((column) => piiByColumn[column.name]?.is_pii).length;

  if (!sources.length) {
    return (
      <Panel title="Columns">
        <EmptyState
          icon={Table2}
          title="No source inspected yet"
          description="Add files or pick database tables on the Source step, then inspect them to load columns."
        />
      </Panel>
    );
  }

  return (
    <div className="columns-step">
      {sources.length > 1 ? (
        <nav className="source-switcher" aria-label="Profiled sources">
          {sources.map((item, index) => {
            const itemSelected = selectedColumnsFor(item.name, (item.columns || []).map((column) => column.name));
            return (
              <button
                key={item.name}
                className={index === activeSourceIndex ? "active" : ""}
                type="button"
                onClick={() => onSelectSource?.(index)}
              >
                <strong>{item.name}</strong>
                <small>{itemSelected.length}/{item.columns?.length || 0} columns</small>
              </button>
            );
          })}
        </nav>
      ) : null}

      <Panel
        title={source?.name || "Columns"}
        description="Only selected columns are profiled, validated and reported."
        aside={`${selected.size} of ${columns.length} columns selected`}
        actions={
          <div className="button-row">
            <button
              className="secondary-button"
              type="button"
              onClick={() => onSetColumns?.(source.name, columns.map((column) => column.name))}
            >
              Select all
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => onSetColumns?.(source.name, [])}
            >
              Clear
            </button>
            {sensitiveCount ? (
              <button
                className="secondary-button"
                type="button"
                title="Deselect every column flagged as sensitive."
                onClick={() =>
                  onSetColumns?.(
                    source.name,
                    columns
                      .filter((column) => !piiByColumn[column.name]?.is_pii)
                      .map((column) => column.name),
                  )
                }
              >
                Exclude PII
              </button>
            ) : null}
          </div>
        }
      >
        <StatStrip
          items={[
            { label: "rows", value: source?.rowCount ?? "-" },
            { label: "columns", value: columns.length },
            { label: "selected", value: selected.size },
            sensitiveCount
              ? { label: "sensitive", value: sensitiveCount, tone: "warning" }
              : null,
          ]}
        />

        <div className="toolbar">
          <label className="inline-field">
            <Search size={16} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Filter columns"
              aria-label="Filter columns"
            />
          </label>
        </div>

        {visible.length ? (
          <DataTable columns={["", "Column", "Type", "Sensitivity", "Sample"]} minWidth="640px">
            {visible.map((column) => {
              const pii = piiByColumn[column.name];
              return (
                <tr key={column.name} className={selected.has(column.name) ? "is-selected" : ""}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selected.has(column.name)}
                      onChange={() =>
                        onToggleColumn?.(source.name, column.name, columns.map((item) => item.name))
                      }
                      aria-label={`Profile ${column.name}`}
                    />
                  </td>
                  <td><span className="column-name">{column.name}</span></td>
                  <td><span className="type-pill">{column.data_type}</span></td>
                  <td>
                    {pii?.is_pii ? (
                      <Badge tone="warning" icon={ShieldAlert} title={pii.reason}>
                        {piiTypeLabel(pii.pii_type)}
                        {pii.confidence ? ` ${Math.round(pii.confidence * 100)}%` : ""}
                      </Badge>
                    ) : (
                      <span className="ui-muted">-</span>
                    )}
                  </td>
                  <td>
                    <code className="pii-sample">{sampleFor(column.name, pii, previewRows)}</code>
                  </td>
                </tr>
              );
            })}
          </DataTable>
        ) : (
          <EmptyState icon={Columns3} size="compact" title="No column matches that filter" />
        )}

        {onContinue ? (
          <div className="step-actions">
            <button className="primary-button" type="button" onClick={onContinue} disabled={!selected.size}>
              Continue to checks
            </button>
            {!selected.size ? <small className="helper-text">Select at least one column.</small> : null}
          </div>
        ) : null}
      </Panel>
    </div>
  );
}

/* Preview values are only shown for columns nothing flagged as sensitive; for the
 * rest the already-masked detector sample stands in, so this table never becomes
 * the one place raw PII leaks through. */
function sampleFor(columnName, pii, previewRows) {
  if (pii?.is_pii) return pii.sample_values?.[0] != null ? String(pii.sample_values[0]) : "masked";
  const row = previewRows.find((item) => item[columnName] !== undefined && item[columnName] !== null);
  if (!row) return "-";
  const value = String(row[columnName]);
  return value.length > 28 ? `${value.slice(0, 28)}...` : value;
}
