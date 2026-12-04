/* A chart for a query result, picked from the shape of the columns.
 *
 * Category + numbers → bars, date + numbers → lines, two numbers → scatter.
 * The analyst can switch to area or pie, change the axes, and save the chart
 * as a PNG; anything that cannot chart says why. */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { saveBlob } from "../services/dataApi.js";
import { t } from "../i18n/index.js";

const SERIES = ["var(--wb-series-1)", "var(--wb-series-2)", "var(--wb-series-3)", "var(--wb-series-4)"];
const PIE_SLICES = 8;
// Slices sit side by side, so they need distinct hues rather than shades of the accent.
const PIE_COLORS = ["var(--wb-series-1)", "var(--wb-series-2)", "var(--wb-series-3)", "var(--wb-series-4)", "#60a5fa", "#a3e635", "#f87171", "#e879f9"];
const MAX_POINTS = 500;
const TYPES = ["bar", "line", "area", "pie", "scatter"];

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
  const frame = useRef(null);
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

  /* A pie shows the largest slices and folds the rest into "Other". */
  const slices = useMemo(() => {
    if (!spec || spec.type !== "pie") return [];
    const key = spec.x || "__row";
    const value = spec.y[0];
    const sorted = data
      .map((point) => ({ name: String(point[key] ?? "∅"), value: Number(point[value]) || 0 }))
      .filter((slice) => slice.value > 0)
      .sort((a, b) => b.value - a.value);
    const kept = sorted.slice(0, PIE_SLICES);
    const rest = sorted.slice(PIE_SLICES).reduce((sum, slice) => sum + slice.value, 0);
    return rest ? [...kept, { name: "Other", value: rest }] : kept;
  }, [data, spec]);

  if (!spec) {
    return <p className="wb-chart-empty">{t("Charts need at least one numeric column in the result.")}</p>;
  }
  const xKey = spec.x || "__row";
  const numericNames = columns.filter((column) => column.kind === "numeric").map((column) => column.name);
  const margin = { top: 8, right: 16, bottom: 8, left: 0 };

  return (
    <div className="wb-chart">
      <div className="wb-chart-controls">
        <div className="wb-segmented small">
          {TYPES.map((type) => (
            <button key={type} type="button" className={spec.type === type ? "active" : ""} onClick={() => setSpec({ ...spec, type })}>
              {type}
            </button>
          ))}
        </div>
        <label>
          {spec.type === "pie" ? t("Label") : "X"}
          <select value={spec.x || ""} onChange={(event) => setSpec({ ...spec, x: event.target.value || null })}>
            <option value="">{t("Row number")}</option>
            {columns.map((column) => <option key={column.name} value={column.name}>{column.name}</option>)}
          </select>
        </label>
        <label>
          {spec.type === "pie" ? t("Value") : "Y"}
          <select value={spec.y[0]} onChange={(event) => setSpec({ ...spec, y: [event.target.value, ...spec.y.slice(1).filter((name) => name !== event.target.value)] })}>
            {numericNames.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        {rows.length > MAX_POINTS ? <span className="wb-muted">{t("First")}{" "}{MAX_POINTS}{" "}{t("rows")}</span> : null}
        <span className="wb-pane-spacer" />
        <button type="button" className="secondary-button small" onClick={() => exportPng(frame.current, `chart_${spec.type}.png`)}>
          <Download size={13} />{" "}{t("PNG")}</button>
      </div>
      <div ref={frame} className="wb-chart-frame">
        <ResponsiveContainer width="100%" height={height}>
          {spec.type === "scatter" ? (
            <ScatterChart margin={margin}>
              <CartesianGrid stroke="var(--fd-rule)" />
              <XAxis dataKey={xKey} name={xKey} type="number" tick={{ fontSize: 11 }} />
              <YAxis dataKey={spec.y[0]} name={spec.y[0]} tick={{ fontSize: 11 }} />
              <Tooltip cursor={{ strokeDasharray: "3 3" }} />
              <Scatter data={data} fill={SERIES[0]} />
            </ScatterChart>
          ) : spec.type === "pie" ? (
            <PieChart margin={margin}>
              <Tooltip />
              <Legend />
              <Pie data={slices} dataKey="value" nameKey="name" innerRadius="45%" outerRadius="80%" paddingAngle={1}>
                {slices.map((slice, index) => (
                  <Cell key={slice.name} fill={slice.name === "Other" ? "var(--fd-text-subtle)" : PIE_COLORS[index % PIE_COLORS.length]} />
                ))}
              </Pie>
            </PieChart>
          ) : spec.type === "line" || spec.type === "area" ? (
            (spec.type === "area" ? AreaChartBody : LineChartBody)({ data, xKey, spec, margin })
          ) : (
            <BarChart data={data} margin={margin}>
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
    </div>
  );
}

function LineChartBody({ data, xKey, spec, margin }) {
  return (
    <LineChart data={data} margin={margin}>
      <CartesianGrid stroke="var(--fd-rule)" vertical={false} />
      <XAxis dataKey={xKey} tick={{ fontSize: 11 }} tickFormatter={shortTick} />
      <YAxis tick={{ fontSize: 11 }} />
      <Tooltip />
      {spec.y.length > 1 ? <Legend /> : null}
      {spec.y.map((name, index) => (
        <Line key={name} type="monotone" dataKey={name} stroke={SERIES[index % SERIES.length]} dot={false} strokeWidth={2} />
      ))}
    </LineChart>
  );
}

function AreaChartBody({ data, xKey, spec, margin }) {
  return (
    <AreaChart data={data} margin={margin}>
      <CartesianGrid stroke="var(--fd-rule)" vertical={false} />
      <XAxis dataKey={xKey} tick={{ fontSize: 11 }} tickFormatter={shortTick} />
      <YAxis tick={{ fontSize: 11 }} />
      <Tooltip />
      {spec.y.length > 1 ? <Legend /> : null}
      {spec.y.map((name, index) => (
        <Area
          key={name}
          type="monotone"
          dataKey={name}
          stroke={SERIES[index % SERIES.length]}
          fill={SERIES[index % SERIES.length]}
          fillOpacity={0.22}
          strokeWidth={2}
        />
      ))}
    </AreaChart>
  );
}

function shortTick(value) {
  const text = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}T00:00:00/.test(text)) return text.slice(0, 10);
  return text.length > 14 ? `${text.slice(0, 13)}…` : text;
}

/* Draw the chart's SVG onto a canvas at twice its size and save it as PNG.
 * CSS variables do not survive serialisation, so computed colours are inlined. */
async function exportPng(container, filename) {
  const svg = container?.querySelector("svg.recharts-surface");
  if (!svg) return;
  const clone = svg.cloneNode(true);
  const originals = svg.querySelectorAll("*");
  clone.querySelectorAll("*").forEach((node, index) => {
    const style = getComputedStyle(originals[index]);
    for (const property of ["fill", "stroke", "stroke-width", "opacity", "fill-opacity", "font-size", "font-family"]) {
      const value = style.getPropertyValue(property);
      if (value) node.style.setProperty(property, value);
    }
  });
  const { width, height } = svg.getBoundingClientRect();
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", width);
  clone.setAttribute("height", height);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = url;
    });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    context.fillStyle = getComputedStyle(document.body).backgroundColor || "#09090b";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(scale, scale);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob) saveBlob(blob, filename);
  } finally {
    URL.revokeObjectURL(url);
  }
}
