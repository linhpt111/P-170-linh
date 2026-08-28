import { FileSpreadsheet, FileText, Database } from "lucide-react";

export function getSourceName(source) {
  return source?.source?.name || source?.source_name || "Unknown source";
}

export function getSourceType(source) {
  return source?.source?.type || source?.source_type || "profiled source";
}

export function getSourceIcon(sourceType, sourceName) {
  const text = `${sourceType} ${sourceName}`.toLowerCase();
  if (text.includes("excel") || text.includes("sheet") || text.includes("xlsx")) return FileSpreadsheet;
  if (text.includes("database") || text.includes("table") || text.includes("sql") || text.includes("postgres")) return Database;
  return FileText;
}

export function formatCompact(value) {
  if (value === "-" || value === null || value === undefined) return "-";
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return Intl.NumberFormat("en", { notation: number >= 10000 ? "compact" : "standard" }).format(number);
}

export function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "-");
  return Intl.DateTimeFormat("en", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatMaybeNumber(value) {
  if (value === null || value === undefined || value === "") return "-";
  return typeof value === "number" ? Number(value.toFixed(3)).toString() : String(value);
}

export function formatPercentValue(value) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) return "-";
  return `${(Number(value) * 100).toFixed(1)}%`;
}

export function groupFindingsByColumn(findings) {
  return (findings || []).reduce((map, finding) => {
    const key = finding.column || "__dataset__";
    const current = map.get(key) || [];
    current.push(finding);
    map.set(key, current);
    return map;
  }, new Map());
}

export function getWorstSeverity(findings) {
  if (!findings?.length) return "ok";
  if (findings.some((finding) => finding.severity === "critical")) return "critical";
  if (findings.some((finding) => finding.severity === "warning")) return "warning";
  return "info";
}

export function getColumnKind(column) {
  const type = String(column?.data_type || "").toLowerCase();
  if (type.includes("bool")) return "boolean";
  if (type.includes("int") || type.includes("double") || type.includes("float") || type.includes("decimal") || type.includes("numeric")) {
    return column?.distinct_ratio !== undefined && column.distinct_ratio <= 0.05 ? "low-cardinality numeric" : "numeric";
  }
  if (type.includes("date") || type.includes("time")) return "datetime";
  return "categorical";
}

export function isCategoricalLike(column) {
  const kind = getColumnKind(column);
  return kind === "categorical" || kind === "boolean" || kind === "low-cardinality numeric" || Number(column?.distinct_ratio) <= 0.05;
}

