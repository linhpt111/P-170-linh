/* A grid column header: type, name, sort and, with stats shown, a glance at
 * the distribution. */

import React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Braces, Calendar, Hash, ToggleLeft, Type } from "lucide-react";
import { t } from "../i18n/index.js";

export const KIND_ICONS = { numeric: Hash, text: Type, date: Calendar, boolean: ToggleLeft, other: Braces };

export function ColumnHeader({ column, showStats = false, stats, sort, onSort, width, onResizeStart, onMenu }) {
  const Icon = KIND_ICONS[column.kind] || Braces;
  const active = sort?.column === column.name;
  const SortIcon = active ? (sort.direction === "desc" ? ArrowDown : ArrowUp) : ArrowUpDown;
  return (
    <th className={`wb-grid-head ${column.kind}`} style={{ width, minWidth: width, maxWidth: width }} onContextMenu={onMenu}>
      <div className="wb-head-top">
        <span className="wb-head-type" title={column.type}><Icon size={12} /></span>
        <span className="wb-head-name" title={`${column.name} · ${column.type}`}>{column.name}</span>
        <button
          type="button"
          className={`wb-head-sort ${active ? "active" : ""}`}
          onClick={() => onSort(column.name)}
          aria-label={`Sort by ${column.name}`}
        >
          <SortIcon size={12} />
        </button>
      </div>
      {showStats ? (
        <>
          <div className="wb-head-chart">
            {stats ? <MiniDistribution stats={stats} /> : <span className="wb-head-chart-placeholder" />}
          </div>
          <div className="wb-head-foot">
            {stats ? (
              <>
                <span title={t("Distinct values")}>{t("uniq:")}{" "}{compact(stats.unique_count)}</span>
                {stats.mean !== null && stats.mean !== undefined ? <span title={t("Mean")}>{t("μ:")}{" "}{compact(stats.mean)}</span> : null}
                {stats.null_count ? <span className="wb-head-null" title={t("Missing values")}>∅ {compact(stats.null_count)}</span> : null}
              </>
            ) : (
              <span className="wb-muted">…</span>
            )}
          </div>
        </>
      ) : null}
      <span className="wb-col-resizer" onMouseDown={onResizeStart} role="separator" aria-label={`Resize ${column.name}`} />
    </th>
  );
}

export function MiniDistribution({ stats, height = 22 }) {
  if (stats.histogram?.length) {
    const max = Math.max(...stats.histogram.map((bin) => bin.count), 1);
    const width = 100 / stats.histogram.length;
    return (
      <svg className="wb-mini-hist" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img" aria-label={t("Distribution")}>
        {stats.histogram.map((bin, index) => {
          const barHeight = bin.count ? Math.max(1.5, (bin.count / max) * height) : 0;
          return (
            <rect key={index} x={index * width + 0.6} y={height - barHeight} width={Math.max(width - 1.2, 0.5)} height={barHeight}>
              <title>{`${formatEdge(bin.start)} – ${formatEdge(bin.end)}: ${bin.count.toLocaleString()}`}</title>
            </rect>
          );
        })}
      </svg>
    );
  }
  if (stats.top_values?.length) {
    const total = stats.top_values.reduce((sum, item) => sum + item.count, 0) || 1;
    let offset = 0;
    return (
      <svg className="wb-mini-cats" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" role="img" aria-label={t("Top values")}>
        {stats.top_values.map((item, index) => {
          const share = (item.percentage || (100 * item.count) / total);
          const rect = (
            <rect key={index} x={offset} y={height - 8} width={Math.max(share - 0.8, 0.5)} height={8} className={`cat-${index % 5}`}>
              <title>{`${String(item.value)}: ${item.count.toLocaleString()} (${item.percentage}%)`}</title>
            </rect>
          );
          offset += share;
          return rect;
        })}
      </svg>
    );
  }
  return <span className="wb-head-chart-placeholder" />;
}

export function compact(value) {
  if (value === null || value === undefined || value === "") return "–";
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  const abs = Math.abs(number);
  if (abs >= 1e9) return `${(number / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(number / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `${(number / 1e3).toFixed(1)}K`;
  if (Number.isInteger(number)) return number.toLocaleString("en-US");
  return number.toLocaleString("en-US", { maximumFractionDigits: abs < 1 ? 3 : 1 });
}

function formatEdge(value) {
  if (typeof value === "string") return value.slice(0, 10);
  return compact(value);
}
