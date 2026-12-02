/* A first chart for a query result, picked from the shape of the columns.
 *
 * Category + numbers → bars, date + numbers → lines, two numbers → scatter.
 * The analyst can switch the axes; anything else says why it cannot chart. */

import React, { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const SERIES = ["var(--wb-series-1)", "var(--wb-series-2)", "var(--wb-series-3)", "var(--wb-series-4)"];
const MAX_POINTS = 500;

export function suggestChart(columns) {
  const numeric = columns.filter((column) => column.kind === "numeric").map((column) => column.name);
  const dates = columns.filter((column) => column.kind === "date").map((column) => column.name);
  const labels = columns.filter((column) => column.kind === "text" || column.kind === "boolean").map((column) => column.name);
  if (!numeric.length) return null;
  if (dates.length) return { type: "line", x: dates[0], y: numeric.slice(0, 3) };
  if (labels.length) return { type: "bar", x: labels[0], y: numeric.slice(0, 3) };
  if (numeric.length >= 2) return { type: "scatter", x: numeric[0], y: [numeric[1]] };
  return { type: "bar", x: null, y: numeric.slice(0, 1) };
}

export function ResultChart({ columns, rows, height = 260 }) {
  const suggestion = useMemo(() => suggestChart(columns), [columns]);
  const [spec, setSpec] = useState(suggestion);
  useEffect(() => setSpec(suggestion), [suggestion]);

  const data = useMemo(() => {
    const index = Object.fromEntries(columns.map((column, position) => [column.name, position]));
    return rows.slice(0, MAX_POINTS).map((row, rowIndex) => {
      const point = { __row: rowIndex + 1 };
      columns.forEach((column) => {
        const value = row[index[column.name]];
        point[column.name] = column.kind === "numeric" && value !== null ? Number(value) : value;
      });
      return point;
    });
  }, [columns, rows]);

  if (!spec) {
    return <p className="wb-chart-empty">Charts need at least one numeric column in the result.</p>;
  }
  const xKey = spec.x || "__row";
  const numericNames = columns.filter((column) => column.kind === "numeric").map((column) => column.name);

  return (
    <div className="wb-chart">
      <div className="wb-chart-controls">
        <div className="wb-segmented small">
          {["bar", "line", "scatter"].map((type) => (
            <button key={type} type="button" className={spec.type === type ? "active" : ""} onClick={() => setSpec({ ...spec, type })}>
              {type}
            </button>
          ))}
        </div>
        <label>
          X
          <select value={spec.x || ""} onChange={(event) => setSpec({ ...spec, x: event.target.value || null })}>
            <option value="">Row number</option>
            {columns.map((column) => <option key={column.name} value={column.name}>{column.name}</option>)}
          </select>
        </label>
        <label>
          Y
          <select value={spec.y[0]} onChange={(event) => setSpec({ ...spec, y: [event.target.value, ...spec.y.slice(1).filter((name) => name !== event.target.value)] })}>
            {numericNames.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        {rows.length > MAX_POINTS ? <span className="wb-muted">First {MAX_POINTS} rows</span> : null}
      </div>
      <ResponsiveContainer width="100%" height={height}>
        {spec.type === "scatter" ? (
          <ScatterChart margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
            <CartesianGrid stroke="var(--fd-rule)" />
            <XAxis dataKey={xKey} name={xKey} type="number" tick={{ fontSize: 11 }} />
            <YAxis dataKey={spec.y[0]} name={spec.y[0]} tick={{ fontSize: 11 }} />
            <Tooltip cursor={{ strokeDasharray: "3 3" }} />
            <Scatter data={data} fill={SERIES[0]} />
          </ScatterChart>
        ) : spec.type === "line" ? (
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
            <CartesianGrid stroke="var(--fd-rule)" vertical={false} />
            <XAxis dataKey={xKey} tick={{ fontSize: 11 }} tickFormatter={shortTick} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip />
            {spec.y.length > 1 ? <Legend /> : null}
            {spec.y.map((name, index) => (
              <Line key={name} type="monotone" dataKey={name} stroke={SERIES[index % SERIES.length]} dot={false} strokeWidth={2} />
            ))}
          </LineChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
            <CartesianGrid stroke="var(--fd-rule)" vertical={false} />
            <XAxis dataKey={xKey} tick={{ fontSize: 11 }} tickFormatter={shortTick} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip cursor={{ fill: "var(--fd-bg-hover)" }} />
            {spec.y.length > 1 ? <Legend /> : null}
            {spec.y.map((name, index) => (
              <Bar key={name} dataKey={name} fill={SERIES[index % SERIES.length]} radius={[3, 3, 0, 0]} />
            ))}
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

function shortTick(value) {
  const text = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}T00:00:00/.test(text)) return text.slice(0, 10);
  return text.length > 14 ? `${text.slice(0, 13)}…` : text;
}
