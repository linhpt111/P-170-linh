/* SQL text helpers shared by the grid, the editor and the assistant. */

const SIMPLE_IDENT = /^[a-z_][a-z0-9_]*$/;
const RESERVED = new Set(["select", "from", "where", "group", "order", "by", "table", "limit", "join", "user", "date", "time", "year", "month", "day", "values", "case", "end", "default", "check", "column", "primary", "key", "all", "and", "or", "not", "null", "true", "false", "with", "as", "on", "in", "is"]);

/* Quote only when needed, so generated SQL stays readable. */
export function quoteIdent(name) {
  const value = String(name);
  if (SIMPLE_IDENT.test(value) && !RESERVED.has(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

export function defaultQueryFor(dataset) {
  return `SELECT *\nFROM ${dataset.sql_name || quoteIdent(dataset.table_name)}\nLIMIT 100;`;
}

