/* A plain, dense table for query results (SQL editor and assistant cards). */

import React from "react";
import { KIND_ICONS } from "../preview/ColumnHeader.jsx";
import { formatCell } from "../preview/format.js";

export function ResultTable({ columns, rows, offset = 0, maxRows, compact = false }) {
  const shown = maxRows ? rows.slice(0, maxRows) : rows;
  return (
    <div className={`wb-result-table-wrap ${compact ? "compact" : ""}`}>
      <table className="wb-result-table">
        <thead>
          <tr>
            {!compact ? <th className="wb-grid-rownum">#</th> : null}
            {columns.map((column) => {
              const Icon = KIND_ICONS[column.kind] || KIND_ICONS.other;
              return (
                <th key={column.name} className={column.kind} title={`${column.name} · ${column.type}`}>
                  {!compact ? <Icon size={11} /> : null} {column.name}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, rowIndex) => (
            <tr key={offset + rowIndex}>
              {!compact ? <td className="wb-grid-rownum">{offset + rowIndex + 1}</td> : null}
              {row.map((value, index) => (
                <td key={index} className={`wb-cell ${columns[index]?.kind || ""} ${value === null ? "null" : ""}`} title={value === null ? "NULL" : formatCell(value)}>
                  {value === null ? (compact ? "–" : "") : formatCell(value, columns[index]?.kind)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
