/* Relationships between tables, found in their data.
 *
 * A table imported from a file carries no foreign keys, yet on a database of
 * several tables the assistant's commonest mistake is a column taken from the
 * wrong table. A column whose values all appear in a key of another table (an
 * inclusion dependency, in the terms of Abedjan et al.) is very likely a
 * reference to it when the names agree as well: the same name, a name ending
 * with the key's name, or a name that says which table it points at
 * (customer_id → customers). Real data is dirty, so a column with enough values
 * may miss a few. Only pairs of column names leave this module; the assistant's
 * repair round shows them to the model, never a value.
 *
 * On the Spider benchmark's databases these rules find 76% of the declared
 * foreign keys, and 85% of what they find is declared (eval/spider/relations.mjs). */

import { query } from "./duckdb.js";
import { quote } from "./ingest.js";

const GENERIC = new Set(["id", "name", "code", "type", "title", "key", "no", "num", "number", "value", "description", "date", "year"]);
const NUMBER = /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|DOUBLE|FLOAT|REAL)$|^DECIMAL\(/;
const SCORE = { "same name": 3, "ends with the key": 2, "names the table": 1 };
// Beyond these the checks would cost more than the repair round they serve.
const MAX_ROWS = 2_000_000;
const MAX_COLUMNS = 60;
const MAX_CHECKS = 300;

const cache = new Map();

function family(type) {
  const kind = String(type || "").toUpperCase();
  if (NUMBER.test(kind)) return "number";
  if (kind === "VARCHAR") return "text";
  return null;
}

const norm = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, "");

function tokens(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/* A word and its singular forms: "countries" → countries, country, countrie. */
function stems(word) {
  const out = new Set([word]);
  if (word.endsWith("ies") && word.length > 4) out.add(`${word.slice(0, -3)}y`);
  if (word.endsWith("es") && word.length > 4) out.add(word.slice(0, -2));
  if (word.endsWith("s") && word.length > 3) out.add(word.slice(0, -1));
  return out;
}

const generic = (words) => [...words].some((word) => GENERIC.has(word));

/* The stems of a name's meaningful words: "car_makers" → car, makers, maker. */
function wordStems(name) {
  const out = new Set();
  for (const token of tokens(name)) {
    const all = stems(token);
    const found = [...all].filter((stem) => stem.length >= 3 && !GENERIC.has(stem));
    if (found.length && !generic(all)) found.forEach((stem) => out.add(stem));
  }
  return out;
}

/* A reference may lack a few of its values in the key, when it has enough values to tell. */
export function allowedMissing(distinct) {
  return distinct >= 20 ? Math.floor(distinct * 0.05) : 0;
}

/* Why the names suggest that child refers to parent, or null. */
export function nameSignal(childTable, child, childIsKey, parentTable, parent) {
  const c = norm(child);
  const p = norm(parent);
  if (c === p && !GENERIC.has(p)) return "same name";
  if (!GENERIC.has(p) && p.length >= 4 && c.endsWith(p)) return "ends with the key";
  if (childTable === parentTable) return null;
  const mine = wordStems(child);
  // A key named after its own table (students.student_id) identifies that table; it refers to no other.
  const words = tokens(childTable).filter((token) => wordStems(token).size);
  if (childIsKey && words.length && words.every((token) => [...stems(token)].some((stem) => mine.has(stem)))) return null;
  const theirs = wordStems(parentTable);
  return [...mine].some((stem) => theirs.has(stem)) ? "names the table" : null;
}

async function columnStats(table) {
  const columns = (table.columns || [])
    .slice(0, MAX_COLUMNS)
    .map((column) => ({ name: column.name, type: column.type, family: family(column.type) }))
    .filter((column) => column.family);
  if (!columns.length) return [];
  const parts = ["count(*)"];
  for (const column of columns) parts.push(`count(DISTINCT ${quote(column.name)})`, `count(${quote(column.name)})`);
  const { rows } = await query(`SELECT ${parts.join(", ")} FROM ${quote(table.table_name)}`);
  const row = rows[0].map(Number);
  const total = row[0];
  return columns.map((column, index) => {
    const distinct = row[1 + 2 * index];
    const present = row[2 + 2 * index];
    return { ...column, distinct, key: total > 0 && distinct === total && present === total };
  });
}

/* How many distinct values of child are not in parent's key. Text against a number
 * compares as numbers, and text that is not a number never matches. */
async function missingValues(child, parent) {
  const k = `k.${quote(parent.column.name)}`;
  const test = child.column.family === parent.column.family ? `${k} = d.v` : `TRY_CAST(${k} AS DOUBLE) = TRY_CAST(d.v AS DOUBLE)`;
  const sql =
    `SELECT count(*) FROM (SELECT DISTINCT ${quote(child.column.name)} AS v FROM ${quote(child.table)} ` +
    `WHERE ${quote(child.column.name)} IS NOT NULL) d WHERE NOT EXISTS (SELECT 1 FROM ${quote(parent.table)} k WHERE ${test})`;
  const { rows } = await query(sql);
  return Number(rows[0][0]);
}

/* The join condition the model should write: a text column is cast to the number's type. */
function joinCondition(child, parent) {
  const left = `${quote(child.table)}.${quote(child.column.name)}`;
  const right = `${quote(parent.table)}.${quote(parent.column.name)}`;
  if (child.column.family === parent.column.family) return `${left} = ${right}`;
  return child.column.family === "text" ? `TRY_CAST(${left} AS ${parent.column.type}) = ${right}` : `${left} = TRY_CAST(${right} AS ${child.column.type})`;
}

async function discover(tables) {
  const stats = [];
  for (const table of tables) {
    if (Number(table.row_count || 0) > MAX_ROWS) continue;
    stats.push({ table: table.table_name, columns: await columnStats(table) });
  }
  const found = [];
  let checks = 0;
  for (const parentTable of stats) {
    for (const key of parentTable.columns.filter((column) => column.key)) {
      for (const childTable of stats) {
        for (const column of childTable.columns) {
          if (childTable.table === parentTable.table && column.name === key.name) continue;
          const allowed = allowedMissing(column.distinct);
          if (column.distinct === 0 || column.distinct > key.distinct + allowed) continue;
          const signal = nameSignal(childTable.table, column.name, column.key, parentTable.table, key.name);
          if (!signal) continue;
          if (checks >= MAX_CHECKS) return choose(found);
          checks += 1;
          const child = { table: childTable.table, column };
          const parent = { table: parentTable.table, column: key };
          if ((await missingValues(child, parent)) <= allowed) found.push({ child, parent, signal });
        }
      }
    }
  }
  return choose(found);
}

/* Each column keeps only the parents its name points at most clearly, and a pair found
 * both ways (two keys of the same values) is one relationship. */
function choose(found) {
  const best = new Map();
  for (const item of found) {
    const id = `${item.child.table}.${item.child.column.name}`;
    best.set(id, Math.max(best.get(id) || 0, SCORE[item.signal]));
  }
  const seen = new Set();
  const out = [];
  for (const item of found) {
    if (SCORE[item.signal] !== best.get(`${item.child.table}.${item.child.column.name}`)) continue;
    const ends = [`${item.child.table}.${item.child.column.name}`, `${item.parent.table}.${item.parent.column.name}`].map((end) => end.toLowerCase()).sort();
    if (seen.has(ends.join("|"))) continue;
    seen.add(ends.join("|"));
    out.push({
      from: { table: item.child.table, column: item.child.column.name },
      to: { table: item.parent.table, column: item.parent.column.name },
      reason: item.signal,
      join: joinCondition(item.child, item.parent),
    });
  }
  return out;
}

/* The relationships among these tables ({ table_name, row_count, columns: [{ name, type }] }),
 * remembered for as long as the tables keep their shape and size. */
export function findRelationships(tables) {
  const signature = JSON.stringify(
    [...tables]
      .map((table) => [table.table_name, Number(table.row_count || 0), (table.columns || []).map((column) => [column.name, column.type])])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
  if (!cache.has(signature)) {
    const pending = discover(tables).catch((error) => {
      cache.delete(signature);
      throw error;
    });
    cache.set(signature, pending);
  }
  return cache.get(signature);
}
