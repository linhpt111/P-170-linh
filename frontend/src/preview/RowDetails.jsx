import React, { useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Modal } from "../shared/ui.jsx";
import { KIND_ICONS } from "./ColumnHeader.jsx";
import { formatCell } from "./format.js";
import { t } from "../i18n/index.js";

/* One row, field by field, with arrow-key navigation through the page. */
export function RowDetails({ columns, rows, index, offset, onNavigate, onClose }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowRight") onNavigate(Math.min(rows.length - 1, index + 1));
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") onNavigate(Math.max(0, index - 1));
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, rows.length, onNavigate, onClose]);

  const row = rows[index];
  return (
    <Modal
      title={`Row ${offset + index + 1}`}
      onClose={onClose}
      footer={
        <div className="wb-row-nav">
          <button type="button" className="secondary-button" disabled={index === 0} onClick={() => onNavigate(index - 1)}>
            <ChevronLeft size={14} />{" "}{t("Previous")}</button>
          <span className="wb-muted">{t("Use the arrow keys to move between rows")}</span>
          <button type="button" className="secondary-button" disabled={index >= rows.length - 1} onClick={() => onNavigate(index + 1)}>{t("Next")}{" "}<ChevronRight size={14} />
          </button>
        </div>
      }
    >
      <dl className="wb-row-details">
        {columns.map((column, columnIndex) => {
          const Icon = KIND_ICONS[column.kind] || KIND_ICONS.other;
          const value = row[columnIndex];
          return (
            <React.Fragment key={column.name}>
              <dt>
                <Icon size={12} /> {column.name}
                <small>{column.type}</small>
              </dt>
              <dd className={value === null ? "null" : ""}>{value === null ? "NULL" : formatCell(value, column.kind)}</dd>
            </React.Fragment>
          );
        })}
      </dl>
    </Modal>
  );
}
