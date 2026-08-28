import React from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { compactLabel } from "../utils/chartData.js";

/* Colours come from tokens.css the same way every other surface does. This
 * chart used to paint its bars a teal (#0F766E) that appears nowhere else in
 * the product, left over from an earlier palette. */
const GRID = "var(--fd-border)";
const BAR = "var(--fd-accent)";
const CURSOR = "var(--fd-bg-hover)";
const TICK = { fontSize: 11, fill: "var(--fd-text-subtle)" };

export function TopValuesChart({ column, height = 220 }) {
  if (!column?.top_values?.length) return <p className="detail-note">No categorical top values available.</p>;
  const data = column.top_values.map((item) => ({
    name: String(item.value),
    shortName: compactLabel(String(item.value), 16),
    count: item.count,
  }));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ left: 14, right: 28, top: 8, bottom: 8 }}>
        <CartesianGrid stroke={GRID} horizontal={false} />
        <XAxis type="number" tick={TICK} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="shortName" width={112} tick={TICK} axisLine={false} tickLine={false} />
        <Tooltip content={<TopValuesTooltip />} cursor={{ fill: CURSOR }} />
        <Bar dataKey="count" fill={BAR} radius={[3, 3, 3, 3]} barSize={16} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function TopValuesTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <span>{payload[0].payload.name}</span>
      <strong>Count: {payload[0].value}</strong>
    </div>
  );
}
