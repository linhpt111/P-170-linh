/* Execution accuracy of the data assistant on a Spider dev subset, through the app.
 *
 * Run prepare.py first. For each Spider database, a fresh browser profile opens VDAgent,
 * imports every table of that database from Parquet into the browser's DuckDB, runs each
 * gold query there, and asks each question with the same askAssistant() the Assistant
 * panel uses, with all the database's tables in context. A question counts as correct
 * when the assistant's first query returns the gold result (eval/match.mjs).
 *
 *   node eval/spider/run.mjs --model qwen2.5-coder:7b --ollama http://127.0.0.1:11434
 *
 * Options: --model, --ollama, --base (the app, default http://127.0.0.1:5173),
 * --only <db_id,...>, --out <file stem>. */

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { match } from "../match.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, "../../frontend/package.json"))("@playwright/test");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, item, index, all) => {
    if (item.startsWith("--")) pairs.push([item.slice(2), all[index + 1] && !all[index + 1].startsWith("--") ? all[index + 1] : true]);
    return pairs;
  }, []),
);
const base = args.base || "http://127.0.0.1:5173";
const llm = { provider: "ollama", model: args.model || "qwen2.5-coder:1.5b", baseUrl: args.ollama || "http://127.0.0.1:11434", apiKey: "" };
const data = join(here, ".data");
const sample = JSON.parse(readFileSync(join(data, "sample.json"), "utf8"));
const only = typeof args.only === "string" ? new Set(args.only.split(",")) : null;
const groups = new Map();
for (const item of sample.questions) {
  if (only && !only.has(item.db_id)) continue;
  if (!groups.has(item.db_id)) groups.set(item.db_id, []);
  groups.get(item.db_id).push(item);
}

const browser = await chromium.launch();
const results = [];
let warmed = false;

for (const [db, items] of groups) {
  const context = await browser.newContext({ locale: "en-US" });
  await context.route("**/spider-data/**", (route) => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/spider-data\//, ""));
    return route.fulfill({ path: join(data, "db", relative), contentType: "application/octet-stream" });
  });
  await context.addInitScript(() => window.localStorage.setItem("vdagent.tour.seen", "1"));
  const page = await context.newPage();
  const openApp = async () => {
    await page.goto(base);
    await page.locator(".wb-sidebar").waitFor({ timeout: 120_000 });
  };
  await openApp();
  if (!warmed) {
    // A dev server that has just started may reload the page once; let that happen first.
    await page.waitForTimeout(5000);
    await openApp();
  }

  // Import the database's tables, then run every gold query in the same engine. A database the
  // app cannot import is reported, and its questions are left out of the score, not guessed.
  const prepared = await page.evaluate(async ({ db: name, tables, golds }) => {
    const workspace = await import("/src/engine/workspace.js");
    for (const table of tables) {
      const blob = await (await fetch(`/spider-data/${name}/${encodeURIComponent(table)}.parquet`)).blob();
      await workspace.importSource({ source: new File([blob], `${table}.parquet`), fileName: `${table}.parquet` });
    }
    const datasets = await workspace.syncDatasets();
    const gold = {};
    for (const [id, sql] of golds) {
      try {
        const result = await workspace.runQuery({ sql, limit: 1000, record_history: false });
        gold[id] = { columns: result.columns.map((entry) => entry.name), rows: result.rows };
      } catch (error) {
        gold[id] = { error: error.message };
      }
    }
    return { datasets, gold };
  }, { db, tables: items[0].tables, golds: items.map((item) => [item.id, item.gold]) }).catch((error) => ({ importError: error.message.split("\n")[0] }));
  if (prepared.importError) {
    console.log(`${db} IMPORT-ERROR ${prepared.importError.slice(0, 160)}`);
    for (const item of items) results.push({ id: item.id, db_id: db, question: item.question, gold_error: `import: ${prepared.importError}` });
    await context.close();
    continue;
  }

  const askOnce = (question) =>
    page.evaluate(
      async ({ message, tables, llm: model }) => {
        const agent = await import("/src/assistant/agent.js");
        const started = performance.now();
        try {
          const out = await agent.askAssistant({ apiBase: "", llm: model, message, history: [], tables });
          return {
            ms: Math.round(performance.now() - started),
            reply: out.reply,
            queries: out.queries.map((query) => ({
              sql: query.sql,
              error: query.error,
              blocked: query.blocked,
              repaired: Boolean(query.repaired),
              result: query.result ? { columns: query.result.columns.map((entry) => entry.name), rows: query.result.rows } : null,
            })),
          };
        } catch (problem) {
          return { ms: Math.round(performance.now() - started), reply: "", queries: [], failure: problem.message };
        }
      },
      { message: question, tables: prepared.datasets, llm },
    );
  // One retry for trouble that is not the model's (the connection dropping, the page reloading).
  const ask = async (question) => {
    const transient = /context was destroyed|Target closed|network error|Failed to fetch|not reachable/i;
    try {
      const answer = await askOnce(question);
      if (!answer.failure || !transient.test(answer.failure)) return answer;
    } catch (error) {
      if (!transient.test(error.message)) throw error;
    }
    await page.waitForTimeout(3000);
    return askOnce(question);
  };

  if (!warmed) {
    await ask("How many rows does each table have?"); // untimed: loads the model
    warmed = true;
  }

  // The app stops a query after 30 s and a reply at its token limit; a question still open
  // after this long means the page is stuck, and the database's other questions are not asked.
  const DEADLINE_MS = 300_000;
  let stuck = false;
  for (const item of items) {
    const gold = prepared.gold[item.id];
    const row = { id: item.id, db_id: db, question: item.question, gold_sql: item.gold, ordered: item.ordered };
    if (gold.error) {
      results.push({ ...row, gold_error: gold.error });
      console.log(`${item.id} GOLD-ERROR ${gold.error.slice(0, 80)}`);
      continue;
    }
    const answer = stuck
      ? { ms: 0, reply: "", queries: [], failure: "not asked: the page was stuck on an earlier question" }
      : await Promise.race([
          ask(item.question),
          new Promise((resolve) => setTimeout(() => resolve({ ms: DEADLINE_MS, reply: "", queries: [], failure: "no answer within 300 s" }), DEADLINE_MS)),
        ]);
    if (answer.failure === "no answer within 300 s") stuck = true;
    const first = answer.queries[0];
    Object.assign(row, match(gold, first?.result, item.ordered), {
      ms: answer.ms,
      failure: answer.failure || null,
      sql: first?.sql || null,
      query_error: first ? first.error : "no query",
      repaired: Boolean(first?.repaired),
      gold_rows: gold.rows.slice(0, 5),
      rows: first?.result ? first.result.rows.slice(0, 5) : null,
    });
    results.push(row);
    console.log(`${item.id} ${(row.lenient ? "ok" : "WRONG").padEnd(6)} ${String(answer.ms).padStart(6)} ms  ${(first?.sql || answer.failure || "").replace(/\s+/g, " ").slice(0, 90)}`);
  }
  await context.close();
}
await browser.close();

/* ---- summary --------------------------------------------------------------------------- */

const scored = results.filter((row) => !row.gold_error);
const count = (test) => scored.filter(test).length;
const pct = (n, total) => (total ? `${n}/${total} (${Math.round((100 * n) / total)}%)` : "–");
const times = scored.map((row) => row.ms).sort((a, b) => a - b);
const byDb = {};
for (const row of scored) {
  byDb[row.db_id] = byDb[row.db_id] || { ok: 0, total: 0 };
  byDb[row.db_id].total += 1;
  if (row.lenient) byDb[row.db_id].ok += 1;
}
const summary = {
  model: `${llm.provider}:${llm.model}`,
  when: new Date().toISOString(),
  set: `Spider dev, ${sample.questions.length} of ${sample.eligible} eligible questions (seed ${sample.seed})`,
  scored: scored.length,
  gold_errors: results.length - scored.length,
  execution_accuracy: pct(count((row) => row.lenient), scored.length),
  execution_accuracy_strict: pct(count((row) => row.strict), scored.length),
  first_query_failed: count((row) => row.query_error && row.query_error !== "no query"),
  no_query: count((row) => row.query_error === "no query"),
  no_answer: count((row) => row.failure),
  fixed_by_repair: count((row) => row.repaired && row.lenient),
  median_ms: times.length ? times[Math.floor(times.length / 2)] : null,
  by_database: byDb,
};
console.log(JSON.stringify(summary, null, 1));
const stem = typeof args.out === "string" ? args.out : `spider-${llm.model.replace(/[^\w.-]+/g, "-")}`;
writeFileSync(join(here, "../results", `${stem}.json`), JSON.stringify({ summary, results }, null, 1));
