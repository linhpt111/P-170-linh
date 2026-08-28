import React, { useMemo } from "react";
import { CheckCircle2, Search, Table2 } from "lucide-react";
import { SeverityLegend } from "./SeverityLegend.jsx";
import { Badge, DataTable, EmptyState, Panel } from "../../shared/ui.jsx";
import { formatMaybeNumber, formatPercentValue, getWorstSeverity } from "../utils/reportMetrics.js";
import { useFilteredColumns } from "../hooks/useReportSelection.js";

export function ColumnSummaryTable({
  columns,
  findingsByColumn,
  selectedColumn,
  setSelectedColumnName,
  filters,
  setFilters,
  sort,
  setSort,
}) {
  const dataTypes = useMemo(() => Array.from(new Set((columns || []).map((column) => column.data_type).filter(Boolean))).sort(), [columns]);
  const visibleColumns = useFilteredColumns(columns, findingsByColumn, filters, sort);

  if (!columns?.length) {
    return (
      <Panel title="Column summary">
        <EmptyState size="flush" description="No column profiling result yet." />
      </Panel>
    );
  }

  function updateFilter(key, value) {
    setFilters({ ...filters, [key]: value });
  }

  function updateSort(key) {
    setSort({
      key,
      direction: sort.key === key && sort.direction === "desc" ? "asc" : "desc",
    });
  }

  return (
    <Panel
      title="Column summary"
      aside={`${visibleColumns.length} of ${columns.length} columns`}
      actions={<SeverityLegend />}
    >
      <div className="report-table-toolbar">
        <label className="search-box compact">
          <Search size={15} />
          <input
            value={filters.search || ""}
            onChange={(event) => updateFilter("search", event.target.value)}
            placeholder="Search column"
            aria-label="Search columns"
          />
        </label>
        <label className="compact-select">
          <span>Type</span>
          <select value={filters.dataType || "all"} onChange={(event) => updateFilter("dataType", event.target.value)}>
            <option value="all">All types</option>
            {dataTypes.map((type) => <option value={type} key={type}>{type}</option>)}
          </select>
        </label>
        <label className="compact-select">
          <span>Issue</span>
          <select value={filters.severity || "all"} onChange={(event) => updateFilter("severity", event.target.value)}>
            <option value="all">All</option>
            <option value="ok">OK</option>
            <option value="critical">Critical</option>
            <option value="warning">Warning</option>
            <option value="info">Info</option>
          </select>
        </label>
      </div>
      <div className="report-column-table-wrap">
        <DataTable
          className="report-column-table"
          minWidth={750}
          caption="Profiled columns"
          head={(
            <>
              <SortableHeader label="Column" sortKey="name" sort={sort} onSort={updateSort} />
              <SortableHeader label="Type" sortKey="data_type" sort={sort} onSort={updateSort} />
              <SortableHeader label="Missing %" sortKey="null_ratio" sort={sort} onSort={updateSort} />
              <SortableHeader label="Distinct %" sortKey="distinct_ratio" sort={sort} onSort={updateSort} />
              <SortableHeader label="Min" sortKey="min" sort={sort} onSort={updateSort} />
              <SortableHeader label="Max" sortKey="max" sort={sort} onSort={updateSort} />
              <th scope="col">Status</th>
            </>
          )}
        >
          {visibleColumns.length ? visibleColumns.map((column) => {
            const columnFindings = findingsByColumn.get(column.name) || [];
            const selected = selectedColumn?.name === column.name;
            return (
              <tr
                key={column.name}
                className={selected ? "selected-row" : ""}
                onClick={() => setSelectedColumnName(column.name)}
              >
                <td><span className="column-name" title={column.name}><Table2 size={14} /> {column.name}</span></td>
                <td><Badge title={column.data_type}>{column.data_type || "-"}</Badge></td>
                <td><MetricBar value={column.null_ratio} tone="warn" /></td>
                <td><MetricBar value={column.distinct_ratio} tone="info" /></td>
                <td title={String(column.min ?? "-")}>{formatMaybeNumber(column.min)}</td>
                <td title={String(column.max ?? "-")}>{formatMaybeNumber(column.max)}</td>
                <td><IssueSummary findings={columnFindings} /></td>
              </tr>
            );
          }) : (
            <tr><td colSpan={7} className="empty-cell">No columns match the current filters.</td></tr>
          )}
        </DataTable>
      </div>
    </Panel>
  );
}

function SortableHeader({ label, sortKey, sort, onSort }) {
  const active = sort.key === sortKey;
  const direction = active ? (sort.direction === "desc" ? "descending" : "ascending") : "none";
  return (
    <th scope="col" aria-sort={direction}>
      <button className={`sort-header ${active ? "active" : ""}`} type="button" onClick={() => onSort(sortKey)}>
        {label}
        <i className="sort-caret" aria-hidden="true" />
      </button>
    </th>
  );
}

function MetricBar({ value, tone }) {
  const percent = Math.max(0, Math.min(100, Number(value || 0) * 100));
  return (
    <span className="metric-bar-cell" title={formatPercentValue(value)}>
      <span className={`metric-bar ${tone}`}><i style={{ width: `${percent}%` }} /></span>
      <span>{formatPercentValue(value)}</span>
    </span>
  );
}

function IssueSummary({ findings }) {
  const severity = getWorstSeverity(findings);
  if (severity === "ok") {
    return <Badge tone="success" icon={CheckCircle2} title="Healthy: no profiling findings">Healthy</Badge>;
  }
  return (
    <Badge tone={severity} title={findings.map((finding) => finding.message).join("\n")}>
      {severity} ({findings.length})
    </Badge>
  );
}
