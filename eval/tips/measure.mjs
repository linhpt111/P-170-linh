/* What each query tip saves, measured in the app's own DuckDB-WASM: the time of the editor's run of a
 * query (its row count and a first page of 500 rows, as workspace.runQuery does) before and after
 * following the tip, on a generated table of one million rows and 20 columns. Median of 5 runs after
 * one warm-up. frontend/src/sql/tips.js flags only the patterns that cost time here.
 *
 *   npm run dev --prefix frontend      (or any running copy of the app)
 *   node eval/tips/measure.mjs http://127.0.0.1:5173 */

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(join(dirname(fileURLToPath(import.meta.url)), "../../frontend/package.json"));
const { chromium } = require("@playwright/test");
const base = process.argv[2] || "http://127.0.0.1:5173";
const browser = await chromium.launch();
const context = await browser.newContext({ locale: "en-US" });
await context.addInitScript(() => window.localStorage.setItem("vdagent.tour.seen", "1"));
const page = await context.newPage();
await page.goto(base);
await page.locator(".wb-sidebar").waitFor({ timeout: 120000 });
await page.waitForTimeout(3000);
const out = await page.evaluate(async () => {
  const ws = await import("/src/engine/workspace.js");
  const db = await import("/src/engine/duckdb.js");
  const extra = Array.from({ length: 13 }, (_, k) => `CAST(hash(i + ${k}) % 100000 AS INTEGER) AS f${k}`).join(", ");
  await db.query(`CREATE OR REPLACE TABLE tb AS SELECT i AS id, 'c' || (i % 10) AS cat, 'city_' || (hash(i) % 1000) AS city,
    'customer_' || (i * 7919 % 100000) AS name, (hash(i * 3) % 100000) / 100.0 AS amount, CAST(hash(i * 5) % 20 AS INTEGER) AS qty,
    DATE '2020-01-01' + CAST(hash(i * 11) % 1500 AS INTEGER) AS day, ${extra} FROM range(1000000) t(i)`, "user");
  await db.query(`CREATE OR REPLACE TABLE sa AS SELECT i AS id, i % 100 AS k FROM range(3000) t(i)`, "user");
  await db.query(`CREATE OR REPLACE TABLE sb AS SELECT i AS id, i % 100 AS k FROM range(3000) t(i)`, "user");
  await db.checkpoint();
  const time = async (sql) => {
    await ws.runQuery({ sql, limit: 500, record_history: false });
    const runs = [];
    for (let r = 0; r < 5; r += 1) {
      const t0 = performance.now();
      const res = await ws.runQuery({ sql, limit: 500, record_history: false });
      runs.push(performance.now() - t0);
      if (r === 0) var total = res.total_rows;
    }
    runs.sort((a, b) => a - b);
    return { ms: Math.round(runs[2]), total };
  };
  const pairs = {
    limit_filter: ["SELECT * FROM tb WHERE amount > 10", "SELECT * FROM tb WHERE amount > 10 LIMIT 1000"],
    limit_plain: ["SELECT id, name, amount FROM tb", "SELECT id, name, amount FROM tb LIMIT 1000"],
    star_filter: ["SELECT * FROM tb WHERE cat = 'c3'", "SELECT id, name, amount FROM tb WHERE cat = 'c3'"],
    star_order: ["SELECT * FROM tb ORDER BY amount", "SELECT id, name, amount FROM tb ORDER BY amount"],
    order_limit: ["SELECT id, name, amount FROM tb ORDER BY amount", "SELECT id, name, amount FROM tb ORDER BY amount LIMIT 1000"],
    wildcard: ["SELECT * FROM tb WHERE name LIKE '%_123%'", "SELECT * FROM tb WHERE name LIKE 'customer_123%'"],
    wildcard_count: ["SELECT count(*) FROM tb WHERE name LIKE '%_123%'", "SELECT count(*) FROM tb WHERE name LIKE 'customer_123%'"],
    distinct: ["SELECT DISTINCT * FROM tb", "SELECT DISTINCT cat, city FROM tb"],
    cross: ["SELECT count(*) FROM sa, sb", "SELECT count(*) FROM sa JOIN sb ON sa.id = sb.id"],
  };
  const result = {};
  for (const [name, [before, after]] of Object.entries(pairs)) result[name] = { before: await time(before), after: await time(after) };
  return result;
});
for (const [name, { before, after }] of Object.entries(out)) console.log(name.padEnd(15), String(before.ms).padStart(6), "ms ->", String(after.ms).padStart(6), "ms", `x${(before.ms / Math.max(after.ms, 1)).toFixed(1)}`, "rows", before.total, "->", after.total);
await browser.close();
