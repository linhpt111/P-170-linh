import React from "react";
import { Modal } from "../shared/ui.jsx";

const FIELD_LABELS = [
  ["test_type", "Test"],
  ["source_name", "Source"],
  ["columns", "Columns"],
  ["statistic", "Statistic"],
  ["p_value", "P-value"],
  ["alpha", "Alpha"],
  ["significant", "Significant"],
  ["sample_size", "Sample size"],
  ["effect_size", "Effect size"],
  ["groups", "Groups"],
];

export function SavedTestDialog({ artifact, onClose }) {
  const payload = artifact?.payload || {};
  const rows = FIELD_LABELS.filter(([key]) => hasValue(payload[key]));

  return (
    <Modal title={artifact.name} onClose={onClose}>
        <table className="fabric-report-table compact key-value-table">
          <tbody>
            {rows.map(([key, label]) => (
              <tr key={key}>
                <th>{label}</th>
                <td>{formatValue(payload[key])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {payload.interpretation ? <p className="saved-test-interpretation">{payload.interpretation}</p> : null}
        <small className="saved-test-meta">Saved {formatDate(artifact.created_at)}</small>
    </Modal>
  );
}

function hasValue(value) {
  if (value === null || value === undefined || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function formatValue(value) {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).map(([key, count]) => `${key}: ${count}`).join(", ");
  }
  if (typeof value === "number") return Number(value.toPrecision(6)).toString();
  return String(value);
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "-");
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}
