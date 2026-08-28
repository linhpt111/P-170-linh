/* Leftovers from before shared/ui.jsx existed. Each of these is still the only
 * implementation of what it does; SeverityBadge was not - ui.jsx carried a
 * second copy with a different shape, and that one is now the only one.
 */

import React from "react";
import { CheckCircle2, XCircle } from "lucide-react";

export function Metric({ label, value }) {
  return (
    <div className="metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function PanelTitle({ title, aside }) {
  return (
    <div className="panel-title">
      <h3>{title}</h3>
      {aside ? <span className="muted">{aside}</span> : null}
    </div>
  );
}

export function TextField({ label, type = "text", value, onChange, disabled = false, placeholder = "" }) {
  return (
    <label>
      {label}
      <input
        type={type}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function EmptyTable({ columns, message }) {
  return (
    <div className="table-wrap">
      <table>
        <tbody>
          <tr>
            <td colSpan={columns} className="empty-cell">{message}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function Toast({ toast }) {
  const message = toast.message || "Request failed. Please try again.";
  return (
    <div className={`toast ${toast.type}`}>
      {toast.type === "critical" ? <XCircle size={16} /> : <CheckCircle2 size={16} />}
      <span>{message}</span>
    </div>
  );
}
