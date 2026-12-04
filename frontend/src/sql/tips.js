/* Performance tips for a query before it runs: what makes it slow or heavy,
 * and, where it is safe, a rewrite that fixes it. The checks read the SQL
 * text and the sizes of the tables it names; nothing is executed. */

import { bareQuery, splitStatements, statementType } from "../engine/sqlScript.js";

const LARGE_TABLE_ROWS = 100_000;

function stripStrings(sql) {
  return sql.replace(/'(?:[^']|'')*'/g, "''").replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

/* Whether the FROM clause lists tables with commas (an implicit cross join).
 * Bracketed arguments, e.g. read_csv('x', header = true), do not count. */
function commaJoin(lower) {
  let flat = lower;
  for (let pass = 0; pass < 5 && /\([^()]*\)/.test(flat); pass += 1) flat = flat.replace(/\([^()]*\)/g, "");
  const clause = /\bfrom\s+([\s\S]*?)(?:\bwhere\b|\bgroup\b|\border\b|\blimit\b|\bhaving\b|\bqualify\b|\bunion\b|\bjoin\b|$)/.exec(flat);
  return Boolean(clause && clause[1].includes(","));
}

/* The workspace tables a query reads, by the names after FROM and JOIN. */
function tablesIn(sql, datasets) {
  const named = new Set();
  const pattern = /\b(?:from|join)\s+("?)([A-Za-z0-9_.]+)\1/gi;
  let match;
  while ((match = pattern.exec(sql))) named.add(match[2].toLowerCase());
  return datasets.filter((dataset) => named.has(dataset.table_name.toLowerCase()));
}

/* [{ id, level: "info" | "warning", title, detail, fix?: { label, sql } }] */
export function analyseQuery(sql, datasets = []) {
  const statements = splitStatements(sql || "");
  if (!statements.length) return [];
  const last = bareQuery(statements[statements.length - 1]);
  if (statementType(last) !== "SELECT") return [];
  const text = stripStrings(last);
  const lower = text.toLowerCase();
  const tables = tablesIn(text, datasets);
  const largest = tables.reduce((max, table) => Math.max(max, Number(table.row_count || 0)), 0);
  const aggregated = /\b(count|sum|avg|min|max|median|group\s+by|distinct)\b/i.test(text);
  const hasLimit = /\blimit\s+\d+/i.test(text);
  const tips = [];

  if (largest >= LARGE_TABLE_ROWS && !hasLimit && !aggregated) {
    tips.push({
      id: "limit",
      level: "warning",
      title: "Add a LIMIT",
      detail: `This reads every row of a ${largest.toLocaleString("en-US")}-row table. A LIMIT shows the first rows at once.`,
      fix: { label: "Add LIMIT 1000", sql: `${last.replace(/\s+$/, "")}\nLIMIT 1000;` },
    });
  }
  if (/select\s+\*/i.test(text) && tables.some((table) => (table.columns || []).length > 15)) {
    tips.push({
      id: "star",
      level: "info",
      title: "Select only the columns you need",
      detail: "SELECT * reads every column; naming a few makes the query lighter on wide tables.",
    });
  }
  if (/\border\s+by\b/i.test(text) && !hasLimit && largest >= LARGE_TABLE_ROWS) {
    tips.push({
      id: "order",
      level: "info",
      title: "Sorting a large result",
      detail: "ORDER BY without LIMIT sorts the whole result. If you only need the top rows, add a LIMIT.",
    });
  }
  if (/\blike\s+'%/i.test(last) || /\bilike\s+'%/i.test(last)) {
    tips.push({
      id: "wildcard",
      level: "info",
      title: "Leading wildcard",
      detail: "LIKE '%…' has to test every value. Fine for small tables; on large ones, filter on other columns first.",
    });
  }
  if (/\bselect\s+distinct\s+\*/i.test(text)) {
    tips.push({
      id: "distinct",
      level: "info",
      title: "DISTINCT over every column",
      detail: "SELECT DISTINCT * compares whole rows. Pick the columns that define a duplicate instead.",
    });
  }
  if (commaJoin(lower) && !/\bwhere\b/i.test(lower)) {
    tips.push({
      id: "cross",
      level: "warning",
      title: "Possible cross join",
      detail: "Tables listed with commas and no WHERE pair every row with every row. Use JOIN … ON instead.",
    });
  }
  return tips;
}
