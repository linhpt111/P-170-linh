/* Performance tips for a query before it runs. The checks read the SQL text and the sizes of the
 * tables it names; nothing is executed. Only patterns that cost time in this engine are flagged:
 * measured in the app's DuckDB-WASM on a table of one million rows and 20 columns
 * (eval/tips/measure.mjs), sorting a whole large result took 3.3 times as long as keeping its
 * first 1,000 rows, and DISTINCT over every column 8.7 times as long as over two. A LIMIT, fewer
 * columns or a wildcard at the end of a LIKE pattern changed the time by 1.7 times or less, since
 * the editor reads one page of the result and DuckDB tests every value of a LIKE either way, so
 * those are not flagged. A comma join without WHERE is flagged for its result, which is rarely
 * the one meant. */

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

/* [{ id, level: "info" | "warning", title, detail }] */
export function analyseQuery(sql, datasets = []) {
  const statements = splitStatements(sql || "");
  if (!statements.length) return [];
  const last = bareQuery(statements[statements.length - 1]);
  if (statementType(last) !== "SELECT") return [];
  const text = stripStrings(last);
  const lower = text.toLowerCase();
  const tables = tablesIn(text, datasets);
  const largest = tables.reduce((max, table) => Math.max(max, Number(table.row_count || 0)), 0);
  const hasLimit = /\blimit\s+\d+/i.test(text);
  const tips = [];

  if (/\border\s+by\b/i.test(text) && !hasLimit && largest >= LARGE_TABLE_ROWS) {
    tips.push({
      id: "order",
      level: "info",
      title: "Sorting a large result",
      detail: "ORDER BY without LIMIT sorts the whole result. If you only need the top rows, a LIMIT lets DuckDB keep just those, several times faster on a large table.",
    });
  }
  if (/\bselect\s+distinct\s+\*/i.test(text) && largest >= LARGE_TABLE_ROWS) {
    tips.push({
      id: "distinct",
      level: "info",
      title: "DISTINCT over every column",
      detail: "SELECT DISTINCT * compares whole rows, which is slow on a large table. Pick the columns that define a duplicate instead.",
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
