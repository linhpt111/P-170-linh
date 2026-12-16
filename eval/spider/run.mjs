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
 * Options: --provider (ollama | openai | anthropic | groq | deepseek; hosted ones go
 * through the bridge server at --api with --key), --model, --ollama, --base (the app,
 * default http://127.0.0.1:5173), --only <db_id,...>, --out <file stem>,
 * --sample <file in .data> (default sample.json; sample-300.json holds its 100 questions),
 * --joins off|list|inline (off: the relationships go to the repair round only, as before they
 * reached the first prompt; compare two runs with eval/compare.mjs),
 * --local-repair on|off (default off: the local fixes before the repair round, agent.js),
 * --samples <n> (default 1: self-consistency, n answers and the one most results agree on),
 * --examples <n> (default 0: n worked examples from Spider train in the prompt, examples.js),
 * --columns exact (the prompt asks the first query for only the columns the question names),
 * --resume (go on from the databases a run that stopped had finished; each finished database is
 * saved to results/<stem>.partial.json, which is removed once the run ends). */

import { createRequire } from "node:module";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { match } from "../match.mjs";
import { serveFolder } from "../serve.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, "../../frontend/package.json"))("@playwright/test");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, item, index, all) => {
    if (item.startsWith("--")) pairs.push([item.slice(2), all[index + 1] && !all[index + 1].startsWith("--") ? all[index + 1] : true]);
    return pairs;
  }, []),
);
const base = args.base || "http://127.0.0.1:5173";
const llm = {
  provider: args.provider || "ollama",
  model: args.model || "qwen2.5-coder:1.5b",
  baseUrl: (args.provider || "ollama") === "ollama" ? args.ollama || "http://127.0.0.1:11434" : "",
  apiKey: args.key || "",
};
// Hosted models are reached through the bridge server; the key travels with each request and is never written out.
const apiBase = args.api || "http://127.0.0.1:8010/api/v1";
const data = join(here, ".data");
const sampleFile = typeof args.sample === "string" ? args.sample : "sample.json";
const sample = JSON.parse(readFileSync(join(data, sampleFile), "utf8"));
// off (default, as the app): the relationships reach the repair round only; list (or on): join
// conditions under the tables; inline: each referencing column marked with the key it holds values of.
const joinsInPrompt = args.joins === "off" ? false : args.joins === "inline" ? "inline" : args.joins === "list" || args.joins === "on" ? true : false;
const localRepair = args["local-repair"] === "on";
const samples = Math.max(1, Number(args.samples) || 1);
const examples = Math.max(0, Number(args.examples) || 0);
const exactColumns = args.columns === "exact";
const only = typeof args.only === "string" ? new Set(args.only.split(",")) : null;
const stem = typeof args.out === "string" ? args.out : `spider-${llm.model.replace(/[^\w.-]+/g, "-")}`;
const groups = new Map();
for (const item of sample.questions) {
  if (only && !only.has(item.db_id)) continue;
  if (!groups.has(item.db_id)) groups.set(item.db_id, []);
  groups.get(item.db_id).push(item);
}

/* Import a database's tables into the page's DuckDB, run its gold queries there, and look up the
 * relationships between its tables; { importError } when the import fails. */
function importDatabase(page, db, items) {
  return page
    .evaluate(
      async ({ db: name, tables, golds, files: base }) => {
        const workspace = await import("/src/engine/workspace.js");
        for (const table of tables) {
          const blob = await (await fetch(`${base}/${name}/${encodeURIComponent(table)}.parquet`)).blob();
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
        // The relationships are looked up here, as the Assistant panel does once an import settles,
        // so the time per question below is the model's and the queries', in both settings.
        const relations = await import("/src/engine/relations.js");
        const started = performance.now();
        const found = await relations.findRelationships(datasets).catch(() => []);
        return { datasets, gold, relations: { found: found.length, ms: Math.round(performance.now() - started) } };
      },
      { db, tables: items[0].tables, golds: items.map((item) => [item.id, item.gold]), files: files.url },
    )
    .catch((error) => ({ importError: error.message.split("\n")[0] }));
}

// A run that stops (the laptop sleeping, a page that will not load) loses only the database it
// was on: each finished database is saved, and --resume starts again after the last one saved.
const partialFile = join(here, "../results", `${stem}.partial.json`);
const settings = { model: `${llm.provider}:${llm.model}`, sampleFile, joinsInPrompt, localRepair, samples, examples, exactColumns };
const results = [];
const relationsByDb = {};
const done = new Set();
if (args.resume && existsSync(partialFile)) {
  const saved = JSON.parse(readFileSync(partialFile, "utf8"));
  if (JSON.stringify(saved.settings) !== JSON.stringify(settings)) throw new Error(`${partialFile} was saved with other settings`);
  results.push(...saved.results);
  Object.assign(relationsByDb, saved.relationsByDb);
  for (const db of saved.done) done.add(db);
  console.log(`resuming after ${done.size} databases (${results.length} questions) from ${partialFile}`);
}

const files = await serveFolder(join(data, "db"));
const browser = await chromium.launch();
let warmed = false;

for (const [db, items] of groups) {
  if (done.has(db)) continue;
  // Import the database's tables, then run every gold query in the same engine. An import that
  // fails (DuckDB-WASM has failed once with "function signature mismatch" on a table it reads
  // fine otherwise) is tried once more in a fresh browser profile; a database that still fails
  // is reported, and its questions are left out of the score, not guessed.
  let context;
  let page;
  let prepared;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    context = await browser.newContext({ locale: "en-US" });
    await context.addInitScript(() => window.localStorage.setItem("vdagent.tour.seen", "1"));
    page = await context.newPage();
    // A page load can pass 30 s when memory is short; try three times before giving up.
    const openApp = async () => {
      for (let tries = 1; ; tries += 1) {
        try {
          await page.goto(base, { timeout: 120_000 });
          await page.locator(".wb-sidebar").waitFor({ timeout: 120_000 });
          return;
        } catch (error) {
          if (tries === 3) throw error;
          console.log(`opening the app failed (${error.message.split("\n")[0].slice(0, 80)}), trying again`);
          await page.waitForTimeout(10_000);
        }
      }
    };
    await openApp();
    if (!warmed) {
      // A dev server that has just started may reload the page once; let that happen first.
      await page.waitForTimeout(5000);
      await openApp();
    }
    prepared = await importDatabase(page, db, items);
    if (!prepared.importError || attempt === 2) break;
    console.log(`${db} import failed (${prepared.importError.slice(0, 100)}), trying again in a fresh profile`);
    await context.close();
  }
  if (prepared.importError) {
    console.log(`${db} IMPORT-ERROR ${prepared.importError.slice(0, 160)}`);
    for (const item of items) results.push({ id: item.id, db_id: db, question: item.question, gold_error: `import: ${prepared.importError}` });
    await context.close();
    continue;
  }
  relationsByDb[db] = prepared.relations;
  console.log(`${db}: ${items.length} questions, ${prepared.relations.found} relationships found in ${prepared.relations.ms} ms`);

  const askOnce = (question) =>
    page.evaluate(
      async ({ message, tables, llm: model, apiBase: api, joinsInPrompt: joins, localRepair: local, samples: answers, examples: shots, exactColumns: exact }) => {
        const agent = await import("/src/assistant/agent.js");
        const started = performance.now();
        try {
          const out = await agent.askAssistant({ apiBase: api, llm: model, message, history: [], tables, joinsInPrompt: joins, localRepair: local, samples: answers, examples: shots, exactColumns: exact });
          return {
            ms: Math.round(performance.now() - started),
            context: out.context || null,
            reply: out.reply,
            queries: out.queries.map((query) => ({
              sql: query.sql,
              error: query.error,
              blocked: query.blocked,
              repaired: Boolean(query.repaired),
              fixed_locally: query.fixedLocally || null,
              first_error: query.firstError || null,
              result: query.result ? { columns: query.result.columns.map((entry) => entry.name), rows: query.result.rows } : null,
            })),
          };
        } catch (problem) {
          return { ms: Math.round(performance.now() - started), reply: "", queries: [], failure: problem.message };
        }
      },
      { message: question, tables: prepared.datasets, llm, apiBase, joinsInPrompt, localRepair, samples, examples, exactColumns },
    );
  // One retry for trouble that is not the model's (the connection dropping, the page reloading).
  const ask = async (question) => {
    const transient = /context was destroyed|Target closed|network error|Failed to fetch|not reachable|Could not reach the model provider/i;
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
    const row = { id: item.id, db_id: db, question: item.question, gold_sql: item.gold, ordered: item.ordered, gold_joins: /\bjoin\b/i.test(item.gold) };
    const message = item.question;
    if (gold.error) {
      results.push({ ...row, gold_error: gold.error });
      console.log(`${item.id} GOLD-ERROR ${gold.error.slice(0, 80)}`);
      continue;
    }
    let deadline;
    const answer = stuck
      ? { ms: 0, reply: "", queries: [], failure: "not asked: the page was stuck on an earlier question" }
      : await Promise.race([
          ask(message),
          new Promise((resolve) => {
            deadline = setTimeout(() => resolve({ ms: DEADLINE_MS, reply: "", queries: [], failure: "no answer within 300 s" }), DEADLINE_MS);
          }),
        ]);
    clearTimeout(deadline); // left running, it would keep the process alive for five minutes after the last question
    if (answer.failure === "no answer within 300 s") stuck = true;
    const first = answer.queries[0];
    Object.assign(row, match(gold, first?.result, item.ordered), {
      ms: answer.ms,
      joins_in_prompt: answer.context?.joins ?? 0,
      system_chars: answer.context?.system_chars ?? null,
      vote: answer.context?.vote || null,
      examples: answer.context?.examples || null,
      failure: answer.failure || null,
      sql: first?.sql || null,
      query_error: first ? first.error : "no query",
      repaired: Boolean(first?.repaired),
      fixed_locally: first?.fixed_locally || null,
      first_error: first?.first_error || null,
      gold_rows: gold.rows.slice(0, 5),
      rows: first?.result ? first.result.rows.slice(0, 5) : null,
    });
    results.push(row);
    console.log(`${item.id} ${(row.lenient ? "ok" : "WRONG").padEnd(6)} ${String(answer.ms).padStart(6)} ms  ${(first?.sql || answer.failure || "").replace(/\s+/g, " ").slice(0, 90)}`);
  }
  await context.close();
  done.add(db);
  writeFileSync(partialFile, JSON.stringify({ settings, done: [...done], relationsByDb, results }));
}
await browser.close();
await files.close();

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
const joined = scored.filter((row) => row.gold_joins);
const summary = {
  model: `${llm.provider}:${llm.model}`,
  when: new Date().toISOString(),
  set: `Spider dev, ${sample.questions.length} of ${sample.eligible} eligible questions (seed ${sample.seed}, ${sampleFile})`,
  joins_in_prompt: joinsInPrompt,
  local_repair: localRepair,
  samples,
  examples,
  exact_columns: exactColumns,
  scored: scored.length,
  gold_errors: results.length - scored.length,
  execution_accuracy: pct(count((row) => row.lenient), scored.length),
  execution_accuracy_strict: pct(count((row) => row.strict), scored.length),
  accuracy_gold_with_join: pct(joined.filter((row) => row.lenient).length, joined.length),
  accuracy_gold_without_join: pct(count((row) => row.lenient && !row.gold_joins), scored.length - joined.length),
  first_query_failed: count((row) => row.query_error && row.query_error !== "no query"),
  no_query: count((row) => row.query_error === "no query"),
  no_answer: count((row) => row.failure),
  fixed_by_repair: count((row) => row.repaired && row.lenient),
  fixed_locally: count((row) => row.fixed_locally && !row.repaired && row.lenient),
  median_ms: times.length ? times[Math.floor(times.length / 2)] : null,
  by_database: byDb,
  relationships_by_database: relationsByDb,
};
console.log(JSON.stringify(summary, null, 1));
writeFileSync(join(here, "../results", `${stem}.json`), JSON.stringify({ summary, results }, null, 1));
rmSync(partialFile, { force: true });
