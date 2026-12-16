/* Compare two runs of the same questions, question by question.
 *
 *   node eval/compare.mjs eval/results/<before>.json eval/results/<after>.json [--labels A,B] [--out file.md]
 *
 * Both files come from eval/spider/run.mjs (or eval/assistant/run.mjs) on the same sample. Only
 * questions scored in both runs count. Accuracy carries a 95% Wilson interval; the difference is
 * tested with the exact McNemar test, which looks only at the questions the two runs disagree on
 * (b: right before, wrong after; c: wrong before, right after), the right test for paired outcomes.
 * Both scorings are shown, strict first (the primary measure). Rows are split by whether the gold
 * query joins tables, and the first query's errors by kind. The
 * questions listed at the end, gained and lost, are those of the lenient scoring. */

import { readFileSync, writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
const files = argv.filter((item, index) => !item.startsWith("--") && !(argv[index - 1] || "").startsWith("--"));
const option = (name) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
};
if (files.length !== 2) {
  console.error("usage: node eval/compare.mjs <before.json> <after.json> [--labels A,B] [--out file.md]");
  process.exit(1);
}
const [labelA, labelB] = (option("labels") || "A,B").split(",");
const [runA, runB] = files.map((file) => JSON.parse(readFileSync(file, "utf8")));

const scored = (run) => new Map(run.results.filter((row) => !row.gold_error).map((row) => [row.id, row]));
const rowsA = scored(runA);
const rowsB = scored(runB);
const ids = [...rowsA.keys()].filter((id) => rowsB.has(id));
const joins = (id) => rowsA.get(id).gold_joins ?? /\bjoin\b/i.test(rowsA.get(id).gold_sql || "");

/* 95% Wilson score interval for k of n. */
function wilson(k, n) {
  if (!n) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const centre = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/* Two-sided exact McNemar p-value: the binomial test of min(b, c) out of b + c at one half. */
function mcnemar(b, c) {
  const n = b + c;
  if (!n) return 1;
  let term = 0.5 ** n; // C(n, 0) / 2^n
  let tail = term;
  for (let k = 1; k <= Math.min(b, c); k += 1) {
    term *= (n - k + 1) / k;
    tail += term;
  }
  return Math.min(1, 2 * tail);
}

/* The change in accuracy, B − A, with an approximate 95% interval for paired proportions (Agresti
 * and Min, 2005: half a question added to each of the four agree/disagree cells). The exact McNemar
 * test is the more conservative of the two, so near the edge the interval can exclude zero while
 * p is a little above 0.05; the test is what decides. */
function pairedChange(lostCount, gainedCount, count) {
  if (!count) return "–";
  const lost = lostCount + 0.5;
  const gained = gainedCount + 0.5;
  const n = count + 2;
  const diff = (gained - lost) / n;
  const se = Math.sqrt(Math.max(0, lost + gained - ((gained - lost) ** 2) / n)) / n;
  const points = (value) => `${value >= 0 ? "+" : ""}${(100 * value).toFixed(1)}`;
  return `${points(diff)} pts<br>(${points(diff - 1.96 * se)} to ${points(diff + 1.96 * se)})`;
}

const pct = (k, n) => (n ? `${k}/${n} (${((100 * k) / n).toFixed(1)}%)` : "–");
const interval = (k, n) => {
  const [low, high] = wilson(k, n);
  return `${(100 * low).toFixed(1)}–${(100 * high).toFixed(1)}%`;
};
const median = (values) => {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};

/* What went wrong with a first query, from DuckDB's message. */
function errorKind(row) {
  const error = row.query_error;
  if (!error) return null;
  if (error === "no query") return "no query";
  if (/Referenced column .* not found|does not have a column named|Referenced table .* not found|Table with name .* does not exist/i.test(error)) return "column or table not where the query looks";
  if (/Ambiguous reference/i.test(error)) return "ambiguous column";
  if (/Only read-only/i.test(error)) return "blocked (not read-only)";
  return "other error";
}

function compare(subset, metric = "lenient") {
  const n = subset.length;
  const a = subset.filter((id) => rowsA.get(id)[metric]).length;
  const b = subset.filter((id) => rowsB.get(id)[metric]).length;
  const lost = subset.filter((id) => rowsA.get(id)[metric] && !rowsB.get(id)[metric]);
  const gained = subset.filter((id) => !rowsA.get(id)[metric] && rowsB.get(id)[metric]);
  return { n, a, b, lost, gained, p: mcnemar(lost.length, gained.length) };
}

const groups = [
  ["All questions", ids],
  ["Gold query joins tables", ids.filter(joins)],
  ["Gold query on one table", ids.filter((id) => !joins(id))],
];

const lines = [];
lines.push(`# ${labelA} vs ${labelB}`);
lines.push("");
lines.push(`- ${labelA}: ${runA.summary.model}, ${runA.summary.set}, ${runA.summary.when}`);
lines.push(`- ${labelB}: ${runB.summary.model}, ${runB.summary.set}, ${runB.summary.when}`);
lines.push(`- Questions scored in both runs: ${ids.length}`);
lines.push("");
for (const metric of ["strict", "lenient"]) {
  lines.push(`**Execution accuracy, ${metric}**${metric === "strict" ? " (primary: same number of columns, closest to the benchmarks' own scoring)" : " (extra columns allowed)"}`);
  lines.push("");
  lines.push(`| Questions | ${labelA} | ${labelB} | Change (95% CI) | Lost / gained | McNemar p |`);
  lines.push("|---|---|---|---|---|---|");
  for (const [name, subset] of groups) {
    const result = compare(subset, metric);
    const change = pairedChange(result.lost.length, result.gained.length, result.n);
    lines.push(
      `| ${name} (${result.n}) | ${pct(result.a, result.n)}<br>95% CI ${interval(result.a, result.n)} | ${pct(result.b, result.n)}<br>95% CI ${interval(result.b, result.n)} | ${change} | ${result.lost.length} / ${result.gained.length} | ${result.p < 0.001 ? "<0.001" : result.p.toFixed(3)} |`,
    );
  }
  lines.push("");
}

const firstFailed = (rows) => ids.filter((id) => rows.get(id).query_error && rows.get(id).query_error !== "no query").length;
const repairedRight = (rows) => ids.filter((id) => rows.get(id).repaired && rows.get(id).lenient).length;
const kinds = new Set(ids.flatMap((id) => [errorKind(rowsA.get(id)), errorKind(rowsB.get(id))]).filter(Boolean));
lines.push(`| Measure | ${labelA} | ${labelB} |`);
lines.push("|---|---|---|");
lines.push(`| First query failed | ${firstFailed(rowsA)} | ${firstFailed(rowsB)} |`);
for (const kind of [...kinds].sort()) {
  lines.push(`| – ${kind} | ${ids.filter((id) => errorKind(rowsA.get(id)) === kind).length} | ${ids.filter((id) => errorKind(rowsB.get(id)) === kind).length} |`);
}
lines.push(`| Right after the repair round | ${repairedRight(rowsA)} | ${repairedRight(rowsB)} |`);
lines.push(`| Joins in the first prompt, median | ${median(ids.map((id) => rowsA.get(id).joins_in_prompt ?? 0))} | ${median(ids.map((id) => rowsB.get(id).joins_in_prompt ?? 0))} |`);
const chars = (rows) => median(ids.map((id) => rows.get(id).system_chars));
const charsA = chars(rowsA);
const charsB = chars(rowsB);
lines.push(`| System prompt, median characters (≈ tokens at 4 characters each) | ${charsA ?? "–"}${charsA ? ` (≈${Math.round(charsA / 4)})` : ""} | ${charsB ?? "–"}${charsB ? ` (≈${Math.round(charsB / 4)})` : ""} |`);
lines.push(`| Time per answer, median | ${(median(ids.map((id) => rowsA.get(id).ms)) / 1000).toFixed(1)} s | ${(median(ids.map((id) => rowsB.get(id).ms)) / 1000).toFixed(1)} s |`);
lines.push("");

const all = compare(ids);
const list = (title, which) => {
  if (!which.length) return;
  lines.push(`**${title}** (${which.length})`);
  lines.push("");
  for (const id of which) {
    const before = rowsA.get(id);
    const after = rowsB.get(id);
    lines.push(`- \`${id}\` ${before.db_id}: ${before.question}`);
    lines.push(`  - ${labelA}: \`${(before.sql || before.query_error || "").replace(/\s+/g, " ").slice(0, 220)}\``);
    lines.push(`  - ${labelB}: \`${(after.sql || after.query_error || "").replace(/\s+/g, " ").slice(0, 220)}\``);
  }
  lines.push("");
};
list(`Right in ${labelB}, wrong in ${labelA}`, all.gained);
list(`Right in ${labelA}, wrong in ${labelB}`, all.lost);

const text = lines.join("\n");
console.log(text);
if (option("out")) writeFileSync(option("out"), `${text}\n`);
