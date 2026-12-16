/* Column statistics for the grid header and the Inspector.
 *
 * Two depths over the same table. `headerStats` is what the grid draws above
 * each column — distinct count, mean and a small histogram or top values — so
 * it stays to one or two aggregate queries per column. `inspect` is the
 * Inspector: per-type statistics, a health score and the problems worth a look,
 * each with a query that lists the rows concerned.
 *
 * The health score has no weights to choose. Each dimension is a simple ratio (Pipino, Lee and Wang,
 * 2002): completeness, the share of cells that are not NULL; uniqueness, the share of rows that do not
 * repeat another; consistency, the share of text values with none of the problems below (extra
 * spaces, an empty string, a number or date stored as text). The score is the lowest of the three,
 * so it is never better than the table's worst dimension. */

import { query, scalar } from "./duckdb.js";
import { literal, quote } from "./ingest.js";

const HISTOGRAM_BINS = 12;
const TOP_VALUES = 5;
const INSPECT_TOP_VALUES = 10;
const MAX_STATS_COLUMNS = 200;
const APPROXIMATE_ABOVE_ROWS = 2_000_000;
const TEXT_TYPE_ISSUE_RATIO = 0.9;

const num = (value) => (value === null || value === undefined ? 0 : Number(value));

async function one(sql) {
  const { rows } = await query(sql);
  return rows[0] || [];
}

/* `foldRanges: false` gives each histogram its own range query, as before; the tests compare. */
export async function headerStats(table, columns, { foldRanges = true } = {}) {
  const qtable = quote(table);
  const total = num(await scalar(`SELECT count(*) FROM ${qtable}`));
  const approximate = total > APPROXIMATE_ABOVE_ROWS;
  const results = [];
  for (const column of columns.slice(0, MAX_STATS_COLUMNS)) {
    const ident = quote(column.name);
    const distinct = approximate ? `approx_count_distinct(${ident})` : `count(DISTINCT ${ident})`;
    const mean = column.kind === "numeric" ? `avg(CAST(${ident} AS DOUBLE))` : "NULL";
    const binned = column.kind === "numeric" || column.kind === "date";
    let row = null;
    let range = null;
    if (binned && foldRanges) {
      // The histogram's range comes with the counts, which saves it a scan of its own.
      const value = binValue(ident, column.kind);
      try {
        row = await one(
          `SELECT ${distinct}, count(${ident}), ${mean},
                  min(${value}) FILTER (WHERE isfinite(${value})), max(${value}) FILTER (WHERE isfinite(${value}))
           FROM ${qtable}`,
        );
        range = { low: row[3], high: row[4] };
      } catch {
        row = null; // a value the range cannot read: count without it, and let the histogram try alone
      }
    }
    if (!row) {
      try {
        row = await one(`SELECT ${distinct}, count(${ident}), ${mean} FROM ${qtable}`);
      } catch {
        results.push({ name: column.name, type: column.type, kind: column.kind, unique_count: 0, null_count: 0, mean: null, histogram: [], top_values: [] });
        continue;
      }
    }
    const stats = {
      name: column.name,
      type: column.type,
      kind: column.kind,
      unique_count: num(row[0]),
      null_count: total - num(row[1]),
      mean: finite(row[2]),
      histogram: [],
      top_values: [],
    };
    if (binned) stats.histogram = await histogram(table, column.name, column.kind, range);
    if (column.kind === "text" || column.kind === "boolean" || (column.kind === "numeric" && stats.unique_count <= 2)) {
      stats.top_values = await topValues(table, column.name, total, TOP_VALUES);
    }
    results.push(stats);
  }
  return results;
}

export async function inspect(dataset, columns) {
  const table = dataset.table_name;
  const qtable = quote(table);
  const total = num(await scalar(`SELECT count(*) FROM ${qtable}`));
  let duplicateRows = 0;
  try {
    duplicateRows = total - num(await scalar(`SELECT count(*) FROM (SELECT DISTINCT * FROM ${qtable})`));
  } catch {
    duplicateRows = 0;
  }

  const inspected = [];
  const problems = [];
  const typeCounts = {};
  let missingCells = 0;
  let textValues = 0;
  let inconsistentValues = 0;
  const shown = columns.slice(0, MAX_STATS_COLUMNS);
  for (const column of shown) {
    const { detail, problems: columnProblems, text, inconsistent } = await inspectColumn(table, column, total);
    inspected.push(detail);
    problems.push(...columnProblems);
    typeCounts[detail.kind] = (typeCounts[detail.kind] || 0) + 1;
    missingCells += detail.null_count;
    textValues += text;
    inconsistentValues += inconsistent;
  }

  if (duplicateRows) {
    problems.unshift({
      id: "duplicates",
      type: "duplicates",
      severity: total && duplicateRows / total > 0.05 ? "high" : "medium",
      column: null,
      title: `${duplicateRows.toLocaleString("en-US")} duplicate rows`,
      detail: `${pct(duplicateRows, total)} of rows repeat another row exactly.`,
      count: duplicateRows,
      examples: [],
      fix_sql: `SELECT *, count(*) AS copies\nFROM ${qtable}\nGROUP BY ALL\nHAVING count(*) > 1\nORDER BY copies DESC;`,
    });
  }

  const cells = total * Math.max(columns.length, 1);
  const completeness = !cells ? 100 : Math.round(100 * (1 - missingCells / cells));
  const uniqueness = !total ? 100 : Math.round(100 * (1 - duplicateRows / total));
  const consistency = !textValues ? 100 : Math.round(100 * (1 - inconsistentValues / textValues));
  const score = Math.min(completeness, uniqueness, consistency);
  const rank = { high: 0, medium: 1, low: 2 };
  problems.sort((a, b) => rank[a.severity] - rank[b.severity] || b.count - a.count);

  return {
    dataset_id: dataset.id,
    table_name: table,
    row_count: total,
    column_count: columns.length,
    size_bytes: dataset.size_bytes || 0,
    missing_cells: missingCells,
    duplicate_rows: duplicateRows,
    health: { score, completeness, uniqueness, consistency },
    type_counts: typeCounts,
    columns: inspected,
    problems,
  };
}

async function inspectColumn(table, column, total) {
  const { name, kind } = column;
  const ident = quote(name);
  const qtable = quote(table);
  const [uniqueRaw, nonNullRaw] = await one(`SELECT count(DISTINCT ${ident}), count(${ident}) FROM ${qtable}`);
  const uniqueCount = num(uniqueRaw);
  const nonNull = num(nonNullRaw);
  const nullCount = total - nonNull;
  const detail = {
    name,
    type: column.type,
    kind,
    unique_count: uniqueCount,
    null_count: nullCount,
    mean: null,
    histogram: [],
    top_values: [],
    null_percentage: total ? round((100 * nullCount) / total, 2) : 0,
    cardinality: nonNull ? round(uniqueCount / nonNull, 4) : 0,
    min: null,
    max: null,
    median: null,
    std: null,
    q1: null,
    q3: null,
    outliers: null,
    avg_length: null,
    min_length: null,
    max_length: null,
    empty_strings: null,
    min_date: null,
    max_date: null,
    date_range_days: null,
    true_count: null,
    false_count: null,
    suggested_queries: [],
  };
  const problems = [];
  let textCount = 0;
  let inconsistent = 0;

  if (kind === "numeric") {
    await numericDetails(table, name, detail);
    detail.histogram = await histogram(table, name, kind);
    if (detail.outliers) {
      problems.push({
        id: `outliers:${name}`,
        type: "outliers",
        severity: "low",
        column: name,
        title: `${detail.outliers.toLocaleString("en-US")} outliers in ${name}`,
        detail: "Values outside 1.5 × IQR of the middle half of the data.",
        count: detail.outliers,
        examples: [],
        fix_sql: outlierSql(table, name, detail.q1, detail.q3),
      });
    }
  } else if (kind === "date") {
    const [low, high] = await one(`SELECT min(${ident}), max(${ident}) FROM ${qtable}`);
    detail.min = low;
    detail.max = high;
    detail.min_date = low;
    detail.max_date = high;
    if (low !== null && high !== null) {
      try {
        detail.date_range_days = num(
          await scalar(`SELECT date_diff('day', CAST(min(${ident}) AS DATE), CAST(max(${ident}) AS DATE)) FROM ${qtable}`),
        );
      } catch {
        detail.date_range_days = null;
      }
    }
    detail.histogram = await histogram(table, name, kind);
  } else if (kind === "boolean") {
    const [trueCount, falseCount] = await one(
      `SELECT count(*) FILTER (WHERE ${ident}), count(*) FILTER (WHERE NOT ${ident}) FROM ${qtable}`,
    );
    detail.true_count = num(trueCount);
    detail.false_count = num(falseCount);
  } else if (kind === "text") {
    const result = await textDetails(table, name, detail, nonNull, uniqueCount);
    problems.push(...result.problems);
    textCount = nonNull;
    inconsistent = result.inconsistent;
  }

  if (["text", "boolean", "numeric", "date"].includes(kind)) {
    detail.top_values = await topValues(table, name, total, INSPECT_TOP_VALUES);
  }

  if (nullCount) {
    const share = total ? nullCount / total : 0;
    problems.push({
      id: `nulls:${name}`,
      type: "nulls",
      severity: share > 0.5 ? "high" : share > 0.1 ? "medium" : "low",
      column: name,
      title: `${nullCount.toLocaleString("en-US")} missing values in ${name}`,
      detail: `${pct(nullCount, total)} of ${name} is empty.`,
      count: nullCount,
      examples: [],
      fix_sql: `SELECT * FROM ${qtable} WHERE ${ident} IS NULL;`,
    });
  }
  if (total > 1 && nonNull && uniqueCount === 1) {
    problems.push({
      id: `constant:${name}`,
      type: "constant",
      severity: "low",
      column: name,
      title: `${name} has a single value`,
      detail: "Every non-empty row holds the same value, so the column carries no information.",
      count: nonNull,
      examples: [],
      fix_sql: `SELECT DISTINCT ${ident} FROM ${qtable};`,
    });
  }

  detail.suggested_queries = suggestedQueries(table, name, kind);
  return { detail, problems, text: textCount, inconsistent };
}

async function numericDetails(table, name, detail) {
  const value = `CAST(${quote(name)} AS DOUBLE)`;
  const row = await one(
    `SELECT min(${value}), max(${value}), avg(${value}), median(${value}), stddev_samp(${value}),
            quantile_cont(${value}, 0.25), quantile_cont(${value}, 0.75)
     FROM ${quote(table)} WHERE isfinite(${value})`,
  );
  [detail.min, detail.max, detail.mean, detail.median, detail.std, detail.q1, detail.q3] = row.map(finite);
  if (detail.q1 !== null && detail.q3 !== null) {
    const iqr = detail.q3 - detail.q1;
    const low = detail.q1 - 1.5 * iqr;
    const high = detail.q3 + 1.5 * iqr;
    detail.outliers = num(await scalar(`SELECT count(*) FROM ${quote(table)} WHERE ${value} < ${low} OR ${value} > ${high}`));
  }
}

async function textDetails(table, name, detail, nonNull, uniqueCount) {
  const ident = quote(name);
  const qtable = quote(table);
  const text = `CAST(${ident} AS VARCHAR)`;
  // Every check reads only a value's text. When values repeat, they are checked once per
  // distinct value and weighted by how often it occurs, instead of once per row: trying to
  // read a word as a number or a date is slow, and a category column repeats a few words a
  // million times. The counts are the same either way.
  const repeats = uniqueCount * 2 <= nonNull;
  const [avgLen, minLen, maxLen, empty, padded, numericLike, dateLike, low, high] = await one(
    repeats
      ? `SELECT CAST(sum(length(v) * n) AS DOUBLE) / sum(n) FILTER (WHERE v IS NOT NULL), min(length(v)), max(length(v)),
                sum(n) FILTER (WHERE v = ''),
                sum(n) FILTER (WHERE v <> trim(v)),
                sum(n) FILTER (WHERE trim(v) <> '' AND TRY_CAST(v AS DOUBLE) IS NOT NULL),
                sum(n) FILTER (WHERE trim(v) <> '' AND TRY_CAST(v AS TIMESTAMP) IS NOT NULL),
                min(v), max(v)
         FROM (SELECT ${text} AS v, count(*) AS n FROM ${qtable} GROUP BY 1)`
      : `SELECT avg(length(${text})), min(length(${text})), max(length(${text})),
                count(*) FILTER (WHERE ${text} = ''),
                count(*) FILTER (WHERE ${text} <> trim(${text})),
                count(*) FILTER (WHERE trim(${text}) <> '' AND TRY_CAST(${text} AS DOUBLE) IS NOT NULL),
                count(*) FILTER (WHERE trim(${text}) <> '' AND TRY_CAST(${text} AS TIMESTAMP) IS NOT NULL),
                min(${text}), max(${text})
         FROM ${qtable}`,
  );
  detail.avg_length = avgLen === null ? null : round(Number(avgLen), 2);
  detail.min_length = minLen === null ? null : num(minLen);
  detail.max_length = maxLen === null ? null : num(maxLen);
  detail.empty_strings = num(empty);
  detail.min = low;
  detail.max = high;

  const problems = [];
  // Values with at least one problem: every empty string and padded value, and in a column of
  // numbers or dates stored as text, every value that reads as one (counted once if also padded).
  let inconsistent = num(empty) + num(padded);
  let storedAs = null;
  const filled = Math.max(nonNull - num(empty), 1);
  if (nonNull && num(numericLike) / filled >= TEXT_TYPE_ISSUE_RATIO) {
    const bad = filled - num(numericLike);
    problems.push({
      id: `type:${name}:numeric`,
      type: "type_issue",
      severity: "medium",
      column: name,
      title: `${name} holds numbers stored as text`,
      detail: `${pct(num(numericLike), filled)} of values parse as numbers${bad ? `; ${bad.toLocaleString("en-US")} do not.` : "."}`,
      count: bad,
      examples: await nonMatchingExamples(table, name, "DOUBLE"),
      fix_sql: `SELECT * FROM ${qtable}\nWHERE trim(${text}) <> '' AND TRY_CAST(${text} AS DOUBLE) IS NULL;`,
    });
    inconsistent += num(numericLike);
    storedAs = "DOUBLE";
  } else if (nonNull && num(dateLike) / filled >= TEXT_TYPE_ISSUE_RATIO) {
    const bad = filled - num(dateLike);
    problems.push({
      id: `type:${name}:date`,
      type: "type_issue",
      severity: "medium",
      column: name,
      title: `${name} holds dates stored as text`,
      detail: `${pct(num(dateLike), filled)} of values parse as dates${bad ? `; ${bad.toLocaleString("en-US")} do not.` : "."}`,
      count: bad,
      examples: await nonMatchingExamples(table, name, "TIMESTAMP"),
      fix_sql: `SELECT * FROM ${qtable}\nWHERE trim(${text}) <> '' AND TRY_CAST(${text} AS TIMESTAMP) IS NULL;`,
    });
    inconsistent += num(dateLike);
    storedAs = "TIMESTAMP";
  }
  if (storedAs && num(padded)) {
    inconsistent -= num(
      await scalar(`SELECT count(*) FROM ${qtable} WHERE ${text} <> trim(${text}) AND TRY_CAST(${text} AS ${storedAs}) IS NOT NULL`),
    );
  }
  if (num(padded)) {
    problems.push({
      id: `whitespace:${name}`,
      type: "whitespace",
      severity: "low",
      column: name,
      title: `${num(padded).toLocaleString("en-US")} values in ${name} have extra spaces`,
      detail: "Leading or trailing spaces make equal values compare as different.",
      count: num(padded),
      examples: await paddedExamples(table, name),
      fix_sql: `SELECT * FROM ${qtable} WHERE ${text} <> trim(${text});`,
    });
  }
  if (num(empty)) {
    problems.push({
      id: `empty:${name}`,
      type: "empty_strings",
      severity: "low",
      column: name,
      title: `${num(empty).toLocaleString("en-US")} empty strings in ${name}`,
      detail: "Blank text is not NULL, so it escapes missing-value checks.",
      count: num(empty),
      examples: [],
      fix_sql: `SELECT * FROM ${qtable} WHERE ${text} = '';`,
    });
  }
  return { problems, inconsistent: Math.min(inconsistent, nonNull) };
}

/* What a histogram bins: the number, or a date's seconds since 1970. */
function binValue(ident, kind) {
  return kind === "numeric" ? `CAST(${ident} AS DOUBLE)` : `epoch(CAST(${ident} AS TIMESTAMP))`;
}

function bins(low, width, kind, counts) {
  return Array.from({ length: HISTOGRAM_BINS }, (_, index) => ({
    start: binEdge(low + index * width, kind),
    end: binEdge(low + (index + 1) * width, kind),
    count: counts.get(index) || 0,
  }));
}

/* `range` ({ low, high }) when the caller already has it; otherwise it is queried here. */
async function histogram(table, name, kind, range = null) {
  const ident = quote(name);
  const qtable = quote(table);
  const value = binValue(ident, kind);
  let low;
  let high;
  if (range) {
    ({ low, high } = range);
  } else {
    try {
      [low, high] = await one(`SELECT min(${value}), max(${value}) FROM ${qtable} WHERE ${ident} IS NOT NULL AND isfinite(${value})`);
    } catch {
      return [];
    }
  }
  if (low === null || high === null || low === undefined) return [];
  low = Number(low);
  high = Number(high);
  if (low === high) {
    const count = num(await scalar(`SELECT count(${ident}) FROM ${qtable}`));
    return [{ start: binEdge(low, kind), end: binEdge(high, kind), count }];
  }
  const width = (high - low) / HISTOGRAM_BINS;
  const { rows } = await query(
    `SELECT least(CAST(floor((${value} - ${low}) / ${width}) AS INTEGER), ${HISTOGRAM_BINS - 1}) AS bucket, count(*)
     FROM ${qtable} WHERE ${ident} IS NOT NULL AND isfinite(${value})
     GROUP BY bucket ORDER BY bucket`,
  );
  return bins(low, width, kind, new Map(rows.map(([bucket, count]) => [num(bucket), num(count)])));
}

function binEdge(value, kind) {
  if (kind === "date") return new Date(value * 1000).toISOString();
  return Math.round(value * 1e6) / 1e6;
}

async function topValues(table, name, total, limit) {
  const ident = quote(name);
  const { rows } = await query(
    `SELECT ${ident} AS value, count(*) AS n FROM ${quote(table)}
     WHERE ${ident} IS NOT NULL GROUP BY ALL ORDER BY n DESC, value LIMIT ${limit}`,
  );
  return rows.map(([value, count]) => ({
    value,
    count: num(count),
    percentage: total ? round((100 * num(count)) / total, 2) : 0,
  }));
}

async function nonMatchingExamples(table, name, target) {
  const text = `CAST(${quote(name)} AS VARCHAR)`;
  const { rows } = await query(
    `SELECT DISTINCT ${text} FROM ${quote(table)}
     WHERE trim(${text}) <> '' AND TRY_CAST(${text} AS ${target}) IS NULL LIMIT 5`,
  );
  return rows.map((row) => String(row[0]));
}

async function paddedExamples(table, name) {
  const text = `CAST(${quote(name)} AS VARCHAR)`;
  const { rows } = await query(`SELECT DISTINCT ${text} FROM ${quote(table)} WHERE ${text} <> trim(${text}) LIMIT 5`);
  return rows.map((row) => `'${row[0]}'`);
}

function outlierSql(table, name, q1, q3) {
  if (q1 === null || q3 === null) return null;
  const iqr = q3 - q1;
  const fmt = (value) => Number(value.toPrecision(6));
  return `SELECT * FROM ${quote(table)}\nWHERE ${quote(name)} < ${fmt(q1 - 1.5 * iqr)} OR ${quote(name)} > ${fmt(q3 + 1.5 * iqr)};`;
}

function suggestedQueries(table, name, kind) {
  const ident = quote(name);
  const qtable = quote(table);
  const queries = [
    { title: "Value distribution", sql: `SELECT ${ident}, count(*) AS n\nFROM ${qtable}\nGROUP BY ALL\nORDER BY n DESC\nLIMIT 50;` },
    { title: "Rows with missing values", sql: `SELECT *\nFROM ${qtable}\nWHERE ${ident} IS NULL;` },
  ];
  if (kind === "numeric") {
    queries.unshift({
      title: "Summary statistics",
      sql: `SELECT min(${ident}) AS min, max(${ident}) AS max, avg(${ident}) AS mean,\n       median(${ident}) AS median, stddev_samp(${ident}) AS std\nFROM ${qtable};`,
    });
  } else if (kind === "date") {
    queries.unshift({
      title: "Rows per month",
      sql: `SELECT date_trunc('month', ${ident}) AS month, count(*) AS n\nFROM ${qtable}\nGROUP BY ALL\nORDER BY month;`,
    });
  } else if (kind === "text") {
    queries.push({ title: "Search values", sql: `SELECT *\nFROM ${qtable}\nWHERE ${ident} ILIKE ${literal("%keyword%")};` });
  }
  return queries;
}

function finite(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function pct(part, whole) {
  if (!whole) return "0%";
  const value = (100 * part) / whole;
  return value < 10 ? `${value.toFixed(1)}%` : `${value.toFixed(0)}%`;
}
