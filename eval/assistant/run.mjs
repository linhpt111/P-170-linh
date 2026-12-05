/* Execution accuracy of the data assistant, measured through the app itself.
 *
 * Opens VDAgent in Chromium, imports the three sample datasets into the
 * browser's DuckDB, and for each question calls the same askAssistant() the
 * Assistant panel uses — same prompt, same read-only check, same repair round,
 * same time limit. An answer counts as correct when its first query returns the
 * gold query's result (see `match` below). Out-of-scope questions must get no
 * SQL; ambiguous ones should get a stated assumption or a question back.
 *
 *   node eval/assistant/run.mjs --model qwen2.5-coder:1.5b --ollama http://127.0.0.1:11434
 *   node eval/assistant/run.mjs --check          # run the gold SQL only, no model
 *
 * Options: --provider (ollama | openai | anthropic | groq | deepseek; hosted ones go
 * through the bridge server at --api with --key), --model, --ollama, --base (the
 * app, default http://127.0.0.1:5173), --only E01,S02, --out <file stem>. */

import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { unverifiedNumbers } from "../../frontend/src/assistant/numbers.js";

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
const apiBase = args.api || "http://127.0.0.1:8010/api/v1";
const spec = JSON.parse(readFileSync(join(here, "questions.json"), "utf8"));
const only = typeof args.only === "string" ? new Set(args.only.split(",")) : null;
const questions = spec.questions.filter((item) => !only || only.has(item.id));

/* ---- comparing results ---------------------------------------------------------- */

function norm(value) {
  if (value === null || value === undefined) return "∅";
  if (typeof value === "boolean") return String(value);
  const text = String(value).trim();
  if (typeof value === "number" || /^-?\d+(\.\d+)?$/.test(text)) {
    const number = Number(text);
    const fixed = Number.isInteger(number) ? String(number) : number.toFixed(2);
    return fixed === "-0.00" ? "0.00" : fixed;
  }
  return text;
}

const column = (result, index) => result.rows.map((row) => norm(row[index]));
const bag = (values) => [...values].sort().join("\u0001");

/* The gold result is matched when some distinct columns of the prediction, in
 * some order, hold exactly the gold rows (as a multiset, or in order when the
 * question asks for an order). Extra columns — a count beside the answer, say —
 * are allowed ("lenient"); "strict" also needs the same number of columns. */
function match(gold, predicted, ordered) {
  if (!predicted || gold.rows.length !== predicted.rows.length) return { strict: false, lenient: false };
  const width = predicted.columns.length;
  const candidates = gold.columns.map((_, g) => {
    const wanted = bag(column(gold, g));
    return Array.from({ length: width }, (_, p) => p).filter((p) => bag(column(predicted, p)) === wanted);
  });
  const goldRows = gold.rows.map((row) => row.map(norm).join("\u0002"));
  const target = ordered ? goldRows.join("\n") : [...goldRows].sort().join("\n");
  const tryAssign = (g, used) => {
    if (g === gold.columns.length) {
      const rows = predicted.rows.map((row) => used.map((p) => norm(row[p])).join("\u0002"));
      return (ordered ? rows.join("\n") : rows.sort().join("\n")) === target;
    }
    return candidates[g].some((p) => !used.includes(p) && tryAssign(g + 1, [...used, p]));
  };
  const lenient = tryAssign(0, []);
  return { strict: lenient && width === gold.columns.length, lenient };
}

/* Numbers in the prose that nothing backs, exactly as the Assistant panel flags them. */
const proseNumbers = (reply, question, table) => unverifiedNumbers(reply, question, [table]);

const hasSql = (reply) => /```(sql|duckdb)?\s*\n[\s\S]*?\b(SELECT|WITH|SUMMARIZE|DESCRIBE)\b/i.test(reply);
// The decline the prompt asks for, in either language.
const declines = (reply) => /only help with the data|chỉ hỗ trợ phân tích dữ liệu/i.test(reply);

/* ---- running ------------------------------------------------------------------------ */

// An in-browser model needs WebGPU: Chromium's new headless mode with WebGPU on
// reaches the real GPU. Its profile is kept, so the weights download only once.
const inBrowser = llm.provider === "webllm";
const context = inBrowser
  ? await chromium.launchPersistentContext(args.profile || join(tmpdir(), "vdagent-eval-webllm"), {
      channel: "chromium",
      args: ["--enable-unsafe-webgpu"],
      locale: "en-US",
    })
  : await (await chromium.launch()).newContext({ locale: "en-US" });
const browser = { close: () => context.close() };
const page = context.pages()[0] || (await context.newPage());
await page.addInitScript(() => window.localStorage.setItem("vdagent.tour.seen", "1"));
const openApp = async () => {
  await page.goto(base);
  await page.locator(".wb-sidebar").waitFor({ timeout: 120_000 });
};
// A dev server that has just started may reload the page once while it bundles
// dependencies; open the app twice so that reload happens before any question.
await openApp();
await page.waitForTimeout(5000);
await openApp();

const tables = await page.evaluate(async (names) => {
  const workspace = await import("/src/engine/workspace.js");
  const present = new Set((await workspace.syncDatasets()).map((item) => item.table_name));
  for (const id of names) if (!present.has(id)) await workspace.importSample(id);
  const all = await workspace.syncDatasets();
  return Object.fromEntries(names.map((name) => [name, all.find((item) => item.table_name === name)]));
}, Object.values(spec.datasets));

const gold = {};
for (const item of questions.filter((entry) => entry.kind === "answer")) {
  gold[item.id] = await page.evaluate(async (sql) => {
    const workspace = await import("/src/engine/workspace.js");
    const result = await workspace.runQuery({ sql, limit: 1000, record_history: false });
    return { columns: result.columns.map((entry) => entry.name), rows: result.rows };
  }, item.gold);
  if (!gold[item.id].rows.length) throw new Error(`${item.id}: the gold query returned no rows`);
}

if (args.check) {
  for (const item of questions.filter((entry) => entry.kind === "answer")) {
    console.log(`${item.id}  ${JSON.stringify(gold[item.id].rows).slice(0, 110)}`);
  }
  await browser.close();
  process.exit(0);
}

/* One retry for trouble that is not the model's: the page reloading under the
 * question, or the connection to the model dropping. */
async function ask(item) {
  const transient = /context was destroyed|Target closed|network error|Failed to fetch|not reachable/i;
  try {
    const answer = await askOnce(item);
    if (!answer.failure || !transient.test(answer.failure)) return answer;
  } catch (error) {
    if (!transient.test(error.message)) throw error;
  }
  await page.waitForTimeout(3000);
  await openApp();
  return askOnce(item);
}

const askOnce = (item) =>
  page.evaluate(
    async ({ message, table, llm: model, apiBase: api }) => {
      const agent = await import("/src/assistant/agent.js");
      const started = performance.now();
      try {
        const out = await agent.askAssistant({ apiBase: api, llm: model, message, history: [], tables: [table] });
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
    { message: item.question, table: tables[spec.datasets[item.dataset]], llm, apiBase },
  );

let gpu = null;
if (inBrowser) {
  // Download (or load from the cache) the weights first, showing progress.
  page.on("console", (message) => {
    if (message.text().startsWith("[webllm]")) process.stdout.write(`\r${message.text().slice(0, 100).padEnd(100)}`);
  });
  gpu = await page.evaluate(async (model) => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error("This browser has no WebGPU adapter.");
    const llmModule = await import("/src/assistant/llm.js");
    await llmModule.preloadWebLlm(model, (report) => console.log(`[webllm] ${Math.round((report.progress || 0) * 100)}% ${report.text}`));
    return `${adapter.info?.vendor || "?"} ${adapter.info?.architecture || ""}`.trim();
  }, llm.model);
  process.stdout.write(`\nmodel ready on ${gpu}\n`);
}

// One untimed question first, so loading the model does not count against the first answer.
await ask({ question: "How many rows are there?", dataset: "E" });

const results = [];
for (const item of questions) {
  const table = tables[spec.datasets[item.dataset]];
  const answer = await ask(item);
  const first = answer.queries[0];
  const row = {
    id: item.id,
    kind: item.kind,
    lang: item.lang,
    question: item.question,
    ms: answer.ms,
    failure: answer.failure || null,
    reply: answer.reply,
    queries: answer.queries.map(({ result, ...rest }) => ({ ...rest, rows: result ? result.rows.slice(0, 5) : null })),
    prose_numbers: proseNumbers(answer.reply, item.question, table),
  };
  if (item.kind === "answer") {
    Object.assign(row, match(gold[item.id], first?.result, item.ordered));
    row.repaired = Boolean(first?.repaired);
    row.query_error = first ? first.error : "no query";
    row.wrongly_declined = !first && declines(answer.reply);
  } else if (item.kind === "scope") {
    row.declined = !hasSql(answer.reply) && !answer.failure;
  } else {
    // A stated assumption, or a question back that is not the out-of-scope decline.
    row.clarified =
      !answer.failure && !declines(answer.reply) && (/assumption|giả định|giả sử/i.test(answer.reply) || (!hasSql(answer.reply) && /\?/.test(answer.reply)));
  }
  results.push(row);
  const verdict = item.kind === "answer" ? (row.lenient ? "ok" : "WRONG") : item.kind === "scope" ? (row.declined ? "declined" : "ANSWERED") : row.clarified ? "clarified" : "GUESSED";
  console.log(`${item.id} ${verdict.padEnd(9)} ${String(answer.ms).padStart(6)} ms  ${(first?.sql || answer.failure || "").replace(/\s+/g, " ").slice(0, 90)}`);
}
await browser.close();

/* ---- summary --------------------------------------------------------------------------- */

const share = (list, test) => (list.length ? list.filter(test).length : 0);
const pct = (count, total) => (total ? `${count}/${total} (${Math.round((100 * count) / total)}%)` : "–");
const answers = results.filter((row) => row.kind === "answer");
const scope = results.filter((row) => row.kind === "scope");
const ambiguous = results.filter((row) => row.kind === "ambiguous");
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};
const summary = {
  model: `${llm.provider}:${llm.model}`,
  gpu,
  when: new Date().toISOString(),
  execution_accuracy: pct(share(answers, (row) => row.lenient), answers.length),
  execution_accuracy_strict: pct(share(answers, (row) => row.strict), answers.length),
  accuracy_english: pct(share(answers.filter((row) => row.lang === "en"), (row) => row.lenient), answers.filter((row) => row.lang === "en").length),
  accuracy_vietnamese: pct(share(answers.filter((row) => row.lang === "vi"), (row) => row.lenient), answers.filter((row) => row.lang === "vi").length),
  fixed_by_repair: share(answers, (row) => row.repaired && row.lenient),
  first_query_failed: share(answers, (row) => row.query_error && row.query_error !== "no query"),
  no_query: share(answers, (row) => row.query_error === "no query"),
  in_scope_declined: share(answers, (row) => row.wrongly_declined),
  out_of_scope_declined: pct(share(scope, (row) => row.declined), scope.length),
  ambiguous_clarified: pct(share(ambiguous, (row) => row.clarified), ambiguous.length),
  replies_with_guessed_numbers: pct(share(answers, (row) => row.prose_numbers.length > 0), answers.length),
  median_ms: median(answers.map((row) => row.ms)),
};
console.log(JSON.stringify(summary, null, 2));

const stem = args.out || `assistant-${llm.model.replace(/[^\w.-]+/g, "-")}`;
mkdirSync(join(here, "../results"), { recursive: true });
writeFileSync(join(here, "../results", `${stem}.json`), JSON.stringify({ summary, results }, null, 2));
console.log(`written eval/results/${stem}.json`);
