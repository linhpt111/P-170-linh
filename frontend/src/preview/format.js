/* How a cell value reads in the grid and the row details. */

export function formatCell(value, kind) {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "object") return JSON.stringify(value);
  if (kind === "date" && typeof value === "string") return value.replace("T00:00:00", "").replace("T", " ");
  if (typeof value === "number" && !Number.isInteger(value)) {
    return value.toLocaleString("en-US", { maximumFractionDigits: 6, useGrouping: false });
  }
  return String(value);
}
