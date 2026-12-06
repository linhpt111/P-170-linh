/* The browser data engine on its own.
 *
 * These drive the same modules the workbench uses (DuckDB-WASM, the catalog,
 * the Inspector, the query tips) directly in the page, so the checks are about
 * results rather than screens. The screen size does not matter here, so they
 * run once, in the desktop project. */

import { expect, test } from "@playwright/test";
import { installMockApi } from "./support/mockApi.js";

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "the engine does not depend on the screen size");
  await installMockApi(page);
  await page.goto("/");
  await page.locator(".wb-sidebar").waitFor();
});

test("scripts split on semicolons outside strings, comments and dollar quotes", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const sql = await import("/src/engine/sqlScript.js");
    const script = [
      "SELECT 'a;b' AS x;",
      "-- a comment; still a comment",
      'SELECT "e;f" FROM t;',
      "/* g; */ SELECT $$h;i$$;",
      "WITH c AS (SELECT 1) INSERT INTO t SELECT * FROM c",
    ].join("\n");
    const parts = sql.splitStatements(script);
    const kinds = ["DROP TABLE t", "SUMMARIZE t", "(SELECT 1)", "COPY t TO 'x.csv'", "ATTACH 'x.db'"];
    return {
      count: parts.length,
      types: parts.map(sql.statementType),
      reads: kinds.map(sql.isReadStatement),
    };
  });
  expect(result.count).toBe(4);
  expect(result.types).toEqual(["SELECT", "SELECT", "SELECT", "INSERT"]);
  expect(result.reads).toEqual([false, true, true, false, false]);
});

test("a CSV becomes a typed table that pages, sorts and searches", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const w = await import("/src/engine/workspace.js");
    const csv = "id,region,amount,day\n1,North,10.50,2024-01-02\n2,South,7.25,2024-01-03\n3,North,12.00,2024-01-04\n";
    const [dataset] = await w.importSource({ source: new File([csv], "sales.csv"), fileName: "sales.csv" });
    const sorted = await w.rows(dataset.id, { offset: 0, limit: 2, sort: "amount", direction: "desc" });
    const found = await w.rows(dataset.id, { offset: 0, limit: 10, search: "south" });
    const typed = await w.runQuery({ sql: "SELECT CAST(1.5 AS DECIMAL(10,2)) AS d, DATE '2024-01-02' AS day", record_history: false });
    return {
      table: dataset.table_name,
      rows: dataset.row_count,
      types: dataset.columns.map((column) => column.type),
      sortedIds: sorted.rows.map((row) => row[0]),
      total: sorted.total_rows,
      found: found.total_rows,
      typed: typed.rows[0],
    };
  });
  expect(result.table).toBe("sales");
  expect(result.rows).toBe(3);
  expect(result.types).toEqual(["BIGINT", "VARCHAR", "DOUBLE", "DATE"]);
  expect(result.sortedIds.map(Number)).toEqual([3, 1]);
  expect(result.total).toBe(3);
  expect(result.found).toBe(1);
  // DECIMAL keeps its scale on the way out of Arrow, and dates read as ISO text.
  expect(result.typed).toEqual([1.5, "2024-01-02"]);
});

test("scripts run statement by statement, errors are clean, and a SELECT saves as a table", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const w = await import("/src/engine/workspace.js");
    const script = await w.runQuery({ sql: "CREATE TABLE t AS SELECT 1 AS x; INSERT INTO t VALUES (2), (3); SELECT * FROM t ORDER BY x" });
    const insert = await w.runQuery({ sql: "INSERT INTO t VALUES (4)" });
    let error = null;
    try {
      await w.runQuery({ sql: "SELECT nope FROM t" });
    } catch (caught) {
      error = caught.message;
    }
    const saved = await w.saveQueryAsTable({ sql: "SELECT x * 10 AS y FROM t", name: "Tens" });
    let refused = null;
    try {
      await w.saveQueryAsTable({ sql: "DROP TABLE t", name: "Bad" });
    } catch (caught) {
      refused = caught.message;
    }
    const history = await w.queryHistory();
    return {
      statements: script.statements_executed,
      rows: script.rows.map((row) => Number(row[0])),
      changed: script.tables_changed,
      insert: insert.message,
      error,
      saved: [saved.table_name, saved.row_count],
      refused,
      history: history.map((entry) => entry.status).sort(),
    };
  });
  expect(result.statements).toBe(3);
  expect(result.rows).toEqual([1, 2, 3]);
  expect(result.changed).toBe(true);
  expect(result.insert).toMatch(/^Insert statement executed/);
  expect(result.error).toContain("nope");
  expect(result.saved).toEqual(["Tens", 4]);
  expect(result.refused).toBe("Save as table needs exactly one SELECT query.");
  expect(result.history).toEqual(["error", "success", "success"]);
});

test("a table exports to CSV, Parquet, JSON and Excel, and each file reads back the same", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const w = await import("/src/engine/workspace.js");
    const csv = "name,score\nAn,9.5\nBình,7\n";
    const [dataset] = await w.importSource({ source: new File([csv], "scores.csv"), fileName: "scores.csv" });
    const back = {};
    for (const format of ["csv", "parquet", "json", "xlsx"]) {
      const { blob } = await w.exportDataset(dataset.id, format);
      const [copy] = await w.importSource({ source: new File([blob], `copy.${format}`), fileName: `copy.${format}` });
      back[format] = (await w.rows(copy.id, { offset: 0, limit: 10 })).rows.map(([name, score]) => [name, Number(score)]);
    }
    return back;
  });
  for (const format of ["csv", "parquet", "json", "xlsx"]) {
    expect(result[format], format).toEqual([
      ["An", 9.5],
      ["Bình", 7],
    ]);
  }
});

test("the inspector finds the problems planted in a table and offers only SELECT queries for them", async ({ page }) => {
  const report = await page.evaluate(async () => {
    const w = await import("/src/engine/workspace.js");
    // One duplicate row, two missing amounts, one region with a leading space.
    const csv = "id,region,amount\n1,North,10\n2, North,\n3,South,\n4,South,7\n4,South,7\n";
    const [dataset] = await w.importSource({ source: new File([csv], "planted.csv"), fileName: "planted.csv" });
    const stats = await w.columnStats(dataset.id);
    const inspected = await w.inspectDataset(dataset.id);
    return {
      missingAmount: stats.find((column) => column.name === "amount")?.null_count,
      duplicates: inspected.duplicate_rows,
      health: inspected.health,
      problems: inspected.problems.map((problem) => problem.title),
      queries: inspected.problems.map((problem) => problem.fix_sql.trim().split(/\s+/)[0].toUpperCase()),
    };
  });
  expect(report.missingAmount).toBe(2);
  expect(report.duplicates).toBe(1);
  expect(report.problems).toContain("1 duplicate rows");
  expect(report.problems).toContain("2 missing values in amount");
  expect(report.problems.some((title) => /region/.test(title) && /spaces/.test(title))).toBe(true);
  expect(report.health.score).toBeGreaterThan(0);
  expect(report.health.score).toBeLessThan(100);
  expect(new Set(report.queries)).toEqual(new Set(["SELECT"]));
});

test("folders hold tables, and deleting a folder moves its tables back to the default one", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const w = await import("/src/engine/workspace.js");
    const [dataset] = await w.importSource({ source: new File(["a\n1\n"], "one.csv"), fileName: "one.csv" });
    const folder = await w.createFolder("QA");
    await w.updateDataset(dataset.id, { folder_id: folder.id, name: "Renamed" });
    const moved = await w.getDataset(dataset.id);
    await w.deleteFolder(folder.id);
    const after = await w.getDataset(dataset.id);
    return { moved: [moved.name, moved.folder_id === folder.id], after: after.folder_id, folders: (await w.listFolders()).map((item) => item.name) };
  });
  expect(result.moved).toEqual(["Renamed", true]);
  // No folder of its own means the default one (shown as "General").
  expect(result.after).toBeNull();
  expect(result.folders[0]).toBe("General");
  expect(result.folders).not.toContain("QA");
});

test("query tips flag slow patterns and stay quiet on good queries", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { analyseQuery } = await import("/src/sql/tips.js");
    const tables = [
      { table_name: "orders", row_count: 1_000_000, columns: Array.from({ length: 20 }, (_, index) => ({ name: `c${index}` })) },
      { table_name: "customers", row_count: 500, columns: [] },
    ];
    const ids = (sql) => analyseQuery(sql, tables).map((tip) => tip.id);
    return {
      everything: ids("SELECT * FROM orders"),
      limited: ids("SELECT c1 FROM orders LIMIT 10"),
      grouped: ids("SELECT c1, c2, count(*) FROM orders GROUP BY c1, c2"),
      cross: ids("SELECT * FROM orders, customers"),
      wildcard: ids("SELECT c1 FROM orders WHERE c2 LIKE '%x' LIMIT 5"),
      write: ids("DELETE FROM orders"),
      fix: analyseQuery("SELECT c1 FROM orders", tables)[0]?.fix?.sql,
    };
  });
  expect(result.everything).toEqual(["limit", "star"]);
  expect(result.limited).toEqual([]);
  expect(result.grouped).toEqual([]);
  expect(result.cross).toContain("cross");
  expect(result.wildcard).toEqual(["wildcard"]);
  expect(result.write).toEqual([]);
  expect(result.fix).toBe("SELECT c1 FROM orders\nLIMIT 1000;");
});

test("a failed engine worker fails the calls in flight, and the next call restarts it with the saved tables", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    await engine.exec("CREATE OR REPLACE TABLE crash_kept AS SELECT 42 AS x");
    await engine.checkpoint();
    const handle = await engine.database();
    // A long query is in flight when the worker reports an error, as DuckDB-WASM sees a crash.
    const inFlight = engine.query("SELECT count(*) FROM range(5000000000)").then(() => "finished", (error) => error.message);
    handle.worker.dispatchEvent(new ErrorEvent("error", { message: "simulated crash" }));
    const message = await inFlight;
    const stateAfterCrash = engine.engineStatus().state;
    const kept = await engine.query("SELECT x FROM crash_kept");
    const restarted = await engine.database();
    return { message, stateAfterCrash, kept: kept.rows, state: engine.engineStatus().state, persistent: restarted.persistent, fresh: restarted !== handle };
  });
  expect(result.message).toContain("The data engine stopped (simulated crash)");
  expect(result.stateAfterCrash).toBe("failed");
  expect(result.kept).toEqual([[42]]);
  expect(result.state).toBe("ready");
  expect(result.persistent).toBe(true);
  expect(result.fresh).toBe(true);
});

test("a query with a time limit stops when the limit passes, and the connection stays usable", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const workspace = await import("/src/engine/workspace.js");
    const started = performance.now();
    let error = null;
    try {
      await workspace.runQuery({ sql: "SELECT count(*) FROM range(50000000000)", limit: 10, timeoutMs: 1000, source: "assistant" });
    } catch (problem) {
      error = { name: problem.name, message: problem.message };
    }
    const elapsed = performance.now() - started;
    const after = await workspace.runQuery({ sql: "SELECT 6 * 7 AS answer", limit: 10, record_history: false });
    return { error, elapsed, after: after.rows };
  });
  expect(result.error?.name).toBe("QueryStopped");
  expect(result.error?.message).toContain("ran longer than 1 s");
  expect(result.elapsed).toBeLessThan(20_000);
  expect(result.after).toEqual([[42]]);
});

test("a checkpoint while a query with a time limit runs waits its turn instead of hanging the engine", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    const catalog = await import("/src/engine/catalog.js");
    await engine.exec("CREATE OR REPLACE TABLE turn_probe AS SELECT range AS id FROM range(15)");
    const counts = [];
    for (let round = 0; round < 20; round += 1) {
      // A write for the checkpoint to flush, then both at once, as when the assistant's
      // next query starts while the history write is being checkpointed.
      await catalog.putDoc("probe", { id: `p${round}`, pad: "x".repeat(2000) });
      const query = engine.queryStoppable("SELECT count(*) FROM turn_probe", { timeoutMs: 5000 });
      setTimeout(() => engine.checkpoint(), round % 4);
      counts.push(Number((await query).rows[0][0]));
    }
    await engine.checkpoint();
    return counts;
  });
  expect(result).toEqual(Array(20).fill(15));
});

test("a query that does not stop when asked is ended by restarting the engine, which keeps the saved tables", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    const workspace = await import("/src/engine/workspace.js");
    await engine.exec("CREATE OR REPLACE TABLE restart_kept AS SELECT 42 AS x");
    await engine.checkpoint();
    const handle = await engine.database();
    const started = performance.now();
    // One step of this join runs for minutes, so the cancel request cannot get in.
    const sql = "SELECT a.x FROM range(200000) a(x), range(200000) b(y) WHERE a.x + b.y = -1";
    const error = await workspace
      .runQuery({ sql, limit: 10, timeoutMs: 1000, source: "assistant" })
      .then(() => null, (problem) => ({ name: problem.name, message: problem.message }));
    const elapsed = performance.now() - started;
    const kept = await engine.query("SELECT x FROM restart_kept");
    const restarted = await engine.database();
    return { error, elapsed, kept: kept.rows, fresh: restarted !== handle, persistent: restarted.persistent, state: engine.engineStatus().state };
  });
  expect(result.error?.name).toBe("QueryStopped");
  expect(result.error?.message).toContain("the data engine was restarted");
  expect(result.elapsed).toBeLessThan(10_000);
  expect(result.kept).toEqual([[42]]);
  expect(result.fresh).toBe(true);
  expect(result.persistent).toBe(true);
  expect(result.state).toBe("ready");
});
