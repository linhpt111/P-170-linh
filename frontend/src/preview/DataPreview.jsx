/* Preview: the rows of one table, a page at a time, with the Inspector beside it.
 *
 * Paging, sorting and search run on the server, so a table of millions of rows
 * costs the browser one page. With stats shown, column headers carry a small
 * distribution drawn from one stats request per table. */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Copy, Filter, Rows3, Search, X } from "lucide-react";
import { fetchColumnStats, fetchRows, runQuery } from "../services/dataApi.js";
import { columnActionItems } from "./columnActions.js";
import { ColumnHeader, compact } from "./ColumnHeader.jsx";
import { InspectorPanel } from "./InspectorPanel.jsx";
import { RowDetails } from "./RowDetails.jsx";
import { formatCell } from "./format.js";
import { Spinner, useConfirm, useContextMenu, usePrompt, useResizer } from "../workbench/primitives.jsx";
import { quoteIdent } from "../sql/sqlText.js";
import { t } from "../i18n/index.js";
import { sampleNote } from "./sampleNote.js";

const PAGE_SIZES = [100, 500, 1000, 5000];
const DEFAULT_WIDTH = 128;

export function DataPreview({
  apiBase,
  userId,
  dataset,
  pageSize,
  onPageSizeChange,
  searchOpen,
  onCloseSearch,
  statsOpen = false,
  inspectorOpen,
  onCloseInspector,
  onOpenSql,
  onAskAssistant,
  showToast,
  refreshKey,
  onTableChanged,
}) {
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState(null);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [stats, setStats] = useState({});
  const [widths, setWidths] = useState({});
  const [selected, setSelected] = useState(null);
  const [detailRow, setDetailRow] = useState(null);
  const [inspectorWidth, setInspectorWidth] = useState(380);
  const menus = useContextMenu();
  const prompt = usePrompt();
  const confirm = useConfirm();
  const searchInput = useRef(null);

  useEffect(() => {
    setPage(0);
    setSort(null);
    setSearch("");
    setSearchText("");
    setSelected(null);
    setWidths({});
  }, [dataset.id]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(0);
    }, 300);
    return () => window.clearTimeout(id);
  }, [searchText]);

  useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
    else setSearchText("");
  }, [searchOpen]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchRows(
      apiBase,
      dataset.id,
      {
        userId,
        offset: page * pageSize,
        limit: pageSize,
        sort: sort?.column,
        direction: sort?.direction,
        search,
      },
      controller.signal,
    )
      .then((next) => setData(next))
      .catch((problem) => {
        if (problem.name !== "AbortError") setError(problem.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [apiBase, userId, dataset.id, page, pageSize, sort, search, refreshKey]);

  useEffect(() => {
    setStats({});
    if (!statsOpen) return undefined;
    const controller = new AbortController();
    fetchColumnStats(apiBase, dataset.id, userId, controller.signal)
      .then((items) => setStats(Object.fromEntries(items.map((item) => [item.name, item]))))
      .catch(() => {});
    return () => controller.abort();
  }, [apiBase, userId, dataset.id, refreshKey, statsOpen]);

  const columns = data?.columns || dataset.columns || [];
  const total = data?.total_rows ?? dataset.row_count;
  const sample = sampleNote(dataset);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total ? page * pageSize + 1 : 0;
  const last = Math.min(total, (page + 1) * pageSize);

  const toggleSort = useCallback((name) => {
    setPage(0);
    setSort((current) => {
      if (current?.column !== name) return { column: name, direction: "asc" };
      if (current.direction === "asc") return { column: name, direction: "desc" };
      return null;
    });
  }, []);

  const resizeInspector = useResizer({ value: inspectorWidth, onChange: setInspectorWidth, min: 300, max: 720, invert: true });

  function startColumnResize(event, name) {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = widths[name] || DEFAULT_WIDTH;
    const move = (moveEvent) => setWidths((current) => ({ ...current, [name]: Math.max(80, Math.min(640, startWidth + moveEvent.clientX - startX)) }));
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("is-resizing-panel");
    };
    document.body.classList.add("is-resizing-panel");
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }

  const table = quoteIdent(dataset.table_name);
  function cellMenu(event, rowIndex, column, value) {
    setSelected({ row: rowIndex, column: column.name });
    const literal = value === null || value === undefined ? null : typeof value === "number" ? String(value) : `'${String(value).replace(/'/g, "''")}'`;
    menus.openAt(event, [
      { label: t("Copy value"), icon: Copy, onClick: () => copy(value, showToast) },
      { label: t("Show row details"), icon: Rows3, onClick: () => setDetailRow(rowIndex) },
      {
        label: literal === null ? "Rows where this is empty" : "Rows with this value",
        icon: Filter,
        onClick: () =>
          onOpenSql(
            literal === null
              ? `SELECT *\nFROM ${table}\nWHERE ${quoteIdent(column.name)} IS NULL;`
              : `SELECT *\nFROM ${table}\nWHERE ${quoteIdent(column.name)} = ${literal};`,
          ),
      },
    ]);
  }

  function headerMenu(event, column) {
    menus.openAt(
      event,
      [
        { label: t("Sort ascending"), onClick: () => { setPage(0); setSort({ column: column.name, direction: "asc" }); } },
        { label: t("Sort descending"), onClick: () => { setPage(0); setSort({ column: column.name, direction: "desc" }); } },
        { divider: true },
        { label: t("Value distribution in SQL"), onClick: () => onOpenSql(`SELECT ${quoteIdent(column.name)}, count(*) AS n\nFROM ${table}\nGROUP BY ALL\nORDER BY n DESC\nLIMIT 50;`) },
        { label: t("Ask the assistant about it"), onClick: () => onAskAssistant(`What stands out in the column "${column.name}" of ${dataset.table_name}?`) },
        { label: t("Copy column name"), icon: Copy, onClick: () => copy(column.name, showToast) },
        { divider: true },
        ...columnActionItems(column, { table, run: changeTable, ask: prompt.ask, confirm: confirm.confirm }),
      ],
      column.name,
    );
  }

  async function changeTable(sql, done) {
    try {
      await runQuery(apiBase, { user_id: userId, workspace_id: dataset.workspace_id, sql, source: "editor" });
      showToast(done, "success");
      onTableChanged?.();
    } catch (problem) {
      showToast(problem.message, "critical");
    }
  }

  const rows = data?.rows || [];
  const offset = data?.offset ?? page * pageSize;

  return (
    <div className="wb-preview">
      <div className="wb-preview-main">
        {searchOpen ? (
          <div className="wb-search-bar">
            <Search size={14} />
            <input
              ref={searchInput}
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder={t("Search all columns of {name}", { name: dataset.name })}
              onKeyDown={(event) => event.key === "Escape" && onCloseSearch()}
            />
            {search ? <span className="wb-muted">{compact(total)}{" "}{t("matching rows")}</span> : null}
            <button type="button" className="wb-icon-button" onClick={onCloseSearch} aria-label={t("Close search")}><X size={14} /></button>
          </div>
        ) : null}

        <div className={`wb-grid-wrap ${loading ? "loading" : ""} ${statsOpen ? "with-stats" : ""}`}>
          {error ? (
            <div className="wb-grid-error">{error}</div>
          ) : (
            <table className="wb-grid">
              <thead>
                <tr>
                  <th className="wb-grid-corner">{loading ? <Spinner size={12} /> : "#"}</th>
                  {columns.map((column) => (
                    <ColumnHeader
                      key={column.name}
                      column={column}
                      showStats={statsOpen}
                      stats={stats[column.name]}
                      sort={sort}
                      onSort={toggleSort}
                      width={widths[column.name] || DEFAULT_WIDTH}
                      onResizeStart={(event) => startColumnResize(event, column.name)}
                      onMenu={(event) => headerMenu(event, column)}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => (
                  <tr key={offset + rowIndex}>
                    <td className="wb-grid-rownum" onClick={() => setDetailRow(rowIndex)} title={t("Show row details")}>{offset + rowIndex + 1}</td>
                    {row.map((value, columnIndex) => {
                      const column = columns[columnIndex];
                      const isSelected = selected?.row === rowIndex && selected?.column === column?.name;
                      return (
                        <td
                          key={columnIndex}
                          className={`wb-cell ${column?.kind || ""} ${value === null ? "null" : ""} ${isSelected ? "selected" : ""}`}
                          onClick={() => setSelected({ row: rowIndex, column: column.name })}
                          onDoubleClick={() => setDetailRow(rowIndex)}
                          onContextMenu={(event) => cellMenu(event, rowIndex, column, value)}
                          title={value === null ? "NULL" : formatCell(value)}
                        >
                          {value === null ? "" : formatCell(value, column?.kind)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!error && !loading && !rows.length ? (
            <div className="wb-grid-empty">{search ? t("No rows match the search.") : t("This table has no rows.")}</div>
          ) : null}
        </div>

        <footer className="wb-grid-foot">
          <label className="wb-page-size">{t("Show")}<select value={pageSize} onChange={(event) => { setPage(0); onPageSizeChange(Number(event.target.value)); }}>
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>{size >= 1000 ? `${size / 1000}K` : size}</option>
              ))}
            </select>{t("rows")}</label>
          <span className="wb-grid-count">
            <strong>{compact(first)} – {compact(last)}</strong>{" "}{t("of")}{" "}<strong>{total.toLocaleString("en-US")}</strong>{" "}{t("rows")}
            {sample ? <span className="wb-sample-tag" title={sample.note}>{sample.short}</span> : null}
            <span className="wb-dot">•</span>
            <strong>{columns.length}</strong>{" "}{t("columns")}</span>
          <div className="wb-pager">
            <button type="button" onClick={() => setPage(0)} disabled={page === 0} aria-label={t("First page")}><ChevronsLeft size={14} /></button>
            <button type="button" onClick={() => setPage((value) => Math.max(0, value - 1))} disabled={page === 0} aria-label={t("Previous page")}><ChevronLeft size={14} /></button>
            <span>{page + 1} / {pages}</span>
            <button type="button" onClick={() => setPage((value) => Math.min(pages - 1, value + 1))} disabled={page >= pages - 1} aria-label={t("Next page")}><ChevronRight size={14} /></button>
            <button type="button" onClick={() => setPage(pages - 1)} disabled={page >= pages - 1} aria-label={t("Last page")}><ChevronsRight size={14} /></button>
          </div>
        </footer>
      </div>

      {inspectorOpen ? (
        <>
          <div className="wb-panel-resizer" onMouseDown={resizeInspector} role="separator" aria-label={t("Resize inspector")} />
          <InspectorPanel
            apiBase={apiBase}
            userId={userId}
            dataset={dataset}
            width={inspectorWidth}
            onClose={onCloseInspector}
            onOpenSql={onOpenSql}
            onAskAssistant={onAskAssistant}
            refreshKey={refreshKey}
          />
        </>
      ) : null}

      {detailRow !== null && rows[detailRow] ? (
        <RowDetails
          columns={columns}
          rows={rows}
          index={detailRow}
          offset={offset}
          onNavigate={setDetailRow}
          onClose={() => setDetailRow(null)}
        />
      ) : null}
      {menus.element}
      {prompt.element}
      {confirm.element}
    </div>
  );
}

function copy(value, showToast) {
  const text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  navigator.clipboard?.writeText(text).then(
    () => showToast?.("Copied", "success"),
    () => showToast?.("Copy failed", "critical"),
  );
}

