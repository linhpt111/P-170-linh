/* How well the app finds relationships between tables, scored against Spider's declared foreign keys.
 *
 * Run prepare.py and prepare_relations.py first. For each database a fresh browser profile opens
 * VDAgent, imports every table from Parquet into the browser's DuckDB, and calls the same
 * findRelationships() the assistant's repair round uses. A found relationship counts when Spider
 * declares a foreign key between the same two columns, in either direction (a join condition has
 * none). The rules were tuned on the dev databases; the train databases are unseen data.
 *
 *   node eval/spider/relations.mjs --split train
 *
 * Options: --split dev|train, --base (the app, default http://127.0.0.1:5173), --only <db_id,...>. */

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, "../../frontend/package.json"))("@playwright/test");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, item, index, all) => {
    if (item.startsWith("--")) pairs.push([item.slice(2), all[index + 1] && !all[index + 1].startsWith("--") ? all[index + 1] : true]);
    return pairs;
  }, []),
);
const base = args.base || "http://127.0.0.1:5173";
const split = args.split === "dev" ? "dev" : "train";
const data = join(here, ".data");
const folder = join(data, split === "dev" ? "db" : "db-train");
const declared = JSON.parse(readFileSync(join(data, "foreign_keys.json"), "utf8"));
const only = typeof args.only === "string" ? new Set(args.only.split(",")) : null;
const databases = readdirSync(folder, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && declared[entry.name]?.split === split)
  .map((entry) => entry.name)
  .filter((db) => !only || only.has(db))
  .sort();

const pair = (a, b) => [a.toLowerCase(), b.toLowerCase()].sort().join(" = ");
const browser = await chromium.launch();
const results = [];
let tp = 0;
let fp = 0;
let fn = 0;

for (const db of databases) {
  const tables = readdirSync(join(folder, db)).filter((name) => name.endsWith(".parquet")).map((name) => name.slice(0, -8));
  const context = await browser.newContext({ locale: "en-US" });
  await context.route("**/spider-data/**", (route) => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/spider-data\//, ""));
    return route.fulfill({ path: join(folder, relative), contentType: "application/octet-stream" });
  });
  await context.addInitScript(() => window.localStorage.setItem("vdagent.tour.seen", "1"));
  const page = await context.newPage();
  await page.goto(base);
  await page.locator(".wb-sidebar").waitFor({ timeout: 120_000 });
  const out = await page
    .evaluate(async ({ name, tables: names }) => {
      const workspace = await import("/src/engine/workspace.js");
      const relations = await import("/src/engine/relations.js");
      for (const table of names) {
        const blob = await (await fetch(`/spider-data/${name}/${encodeURIComponent(table)}.parquet`)).blob();
        await workspace.importSource({ source: new File([blob], `${table}.parquet`), fileName: `${table}.parquet` });
      }
      const datasets = await workspace.syncDatasets();
      const started = performance.now();
      const found = await relations.findRelationships(datasets);
      return {
        ms: Math.round(performance.now() - started),
        tables: datasets.map((item) => item.table_name),
        found: found.map((item) => ({ from: `${item.from.table}.${item.from.column}`, to: `${item.to.table}.${item.to.column}`, reason: item.reason })),
      };
    }, { name: db, tables })
    .catch((error) => ({ error: error.message.split("\n")[0] }));
  await context.close();
  if (out.error) {
    console.log(`${db} ERROR ${out.error.slice(0, 160)}`);
    results.push({ db, error: out.error });
    continue;
  }
  const gold = new Set(declared[db].foreign_keys.map(([ct, cc, pt, pc]) => pair(`${ct}.${cc}`, `${pt}.${pc}`)));
  const got = new Set(out.found.map((item) => pair(item.from, item.to)));
  const hit = [...got].filter((item) => gold.has(item));
  const extra = [...got].filter((item) => !gold.has(item));
  const missed = [...gold].filter((item) => !got.has(item));
  tp += hit.length;
  fp += extra.length;
  fn += missed.length;
  const renamed = tables.filter((table) => !out.tables.some((name) => name.toLowerCase() === table.toLowerCase()));
  results.push({ db, ms: out.ms, tables: tables.length, declared: gold.size, found: got.size, hit: hit.length, extra, missed, renamed, relationships: out.found });
  console.log(`${db.padEnd(34)} tables ${String(tables.length).padStart(2)} declared ${String(gold.size).padStart(2)} found ${String(got.size).padStart(2)} hit ${String(hit.length).padStart(2)} ${String(out.ms).padStart(6)} ms${renamed.length ? `  renamed: ${renamed.join(", ")}` : ""}`);
}
await browser.close();

const times = results.filter((row) => row.ms !== undefined).map((row) => row.ms).sort((a, b) => a - b);
const summary = {
  split,
  when: new Date().toISOString(),
  databases: results.filter((row) => !row.error).length,
  errors: results.filter((row) => row.error).length,
  declared: tp + fn,
  found: tp + fp,
  precision: `${tp}/${tp + fp} (${((100 * tp) / Math.max(1, tp + fp)).toFixed(1)}%)`,
  recall: `${tp}/${tp + fn} (${((100 * tp) / Math.max(1, tp + fn)).toFixed(1)}%)`,
  median_ms: times.length ? times[Math.floor(times.length / 2)] : null,
  max_ms: times.length ? times[times.length - 1] : null,
};
console.log(JSON.stringify(summary, null, 1));
writeFileSync(join(here, "../results", `spider-relations-${split}.json`), JSON.stringify({ summary, results }, null, 1));
