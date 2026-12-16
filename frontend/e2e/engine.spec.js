/* The browser data engine on its own.
 *
 * These drive the same modules the workbench uses (DuckDB-WASM, the catalog,
 * the Inspector, the query tips) directly in the page, so the checks are about
 * results rather than screens. The screen size does not matter here, so they
 * run once, in the desktop project.
 *
 * Tiếng Việt: các ca này không bấm giao diện mà gọi thẳng các hàm của động cơ dữ liệu ngay trong trang,
 * rồi so kết quả với đáp án đã biết trước. Chỉ chạy trên bản desktop.
 */

import { expect, test } from "@playwright/test";
import { installMockApi } from "./support/mockApi.js";

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "the engine does not depend on the screen size");
  await installMockApi(page);
  await page.goto("/");
  await page.locator(".wb-sidebar").waitFor();
});

// Tách script SQL theo dấu ";" mà không cắt nhầm ";" nằm trong chuỗi, chú thích hay $$...$$;
// nhận đúng loại từng câu và biết câu nào chỉ đọc dữ liệu (DROP, COPY, ATTACH bị coi là ghi).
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

// Nhập một file CSV: ra bảng 3 dòng với đúng kiểu cột (số nguyên, chữ, số thực, ngày); phân trang,
// sắp xếp và tìm kiếm đều đúng; giá trị DECIMAL và DATE trả ra đúng.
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

// Ô tìm kiếm bỏ qua những cột không thể chứa từ cần tìm để chạy nhanh hơn. Với 29 từ khoá và đủ kiểu
// dữ liệu khó (inf, NaN, ngày vô cực, UUID...), số dòng tìm được phải bằng cách dò tất cả các cột.
test("search skips only the columns whose text cannot hold the term, so it finds the same rows", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    const workspace = await import("/src/engine/workspace.js");
    // Every type the search leaves out for some terms, with the values whose text is unusual.
    await engine.exec(`CREATE OR REPLACE TABLE search_types AS SELECT * FROM (VALUES
      (1::BIGINT, -2.5::DECIMAL(6,2), 'inf'::DOUBLE, DATE '2024-03-05', TIMESTAMPTZ '2024-03-05 10:00:00+00', TIME '10:20:30', true, '1b4e28ba-2fa1-11d2-883f-0016d3cca427'::UUID, 'Promo code', INTERVAL 3 DAY),
      (-7, 0.10, 'nan'::DOUBLE, DATE '0044-03-15 (BC)', 'infinity'::TIMESTAMPTZ, TIME '23:59:59.5', false, NULL, 'plain', INTERVAL 2 HOUR),
      (12345, 99.99, 1e20, 'infinity'::DATE, TIMESTAMPTZ '1999-12-31 23:00:00+00', NULL, NULL, '00000000-0000-0000-0000-000000000000'::UUID, NULL, NULL),
      (NULL, NULL, -1.5e-7, NULL, NULL, TIME '00:00:00', true, NULL, 'Sale 50% off', INTERVAL 1 MONTH)
    ) t(i, d, f, dt, ts, tm, b, u, s, iv)`);
    const dataset = (await workspace.syncDatasets()).find((item) => item.table_name === "search_types");
    const columns = await workspace.tableColumns("search_types");
    const terms = ["promo", "1", "-", "2024", "inf", "nan", "bc", "(", "true", "fal", "e+", "e-", "10:2", "day", "hour", "mon",
      "_", "%", "a", "1b4e", "x", ".5", "+00", "infinity", "0.1", "50%", "2_5", "00:00", "sale"];
    // Infinite dates and timestamps reach the grid as DuckDB writes them.
    const shown = await workspace.rows(dataset.id, { limit: 10 });
    const infinite = shown.rows.flatMap((row) => [row[3], row[4]]).filter((value) => /infinity/.test(String(value)));
    if (infinite.length !== 2) throw new Error(`infinite values shown as ${JSON.stringify(shown.rows.map((row) => [row[3], row[4]]))}`);
    return Promise.all(
      terms.map(async (term) => {
        const everyColumn = columns.map((column) => `CAST("${column.name}" AS VARCHAR) ILIKE '%${term}%'`).join(" OR ");
        const expected = Number((await engine.query(`SELECT count(*) FROM search_types WHERE ${everyColumn}`)).rows[0][0]);
        const found = (await workspace.rows(dataset.id, { search: term, limit: 10 })).total_rows;
        return { term, expected, found };
      }),
    );
  });
  for (const row of result) expect(row, row.term).toEqual({ term: row.term, expected: row.expected, found: row.expected });
  expect(result.filter((row) => row.expected > 0).length).toBeGreaterThan(20);
});

// Thống kê đầu cột và Inspector quét bảng ít lần hơn cách cũ. Trên bảng 6.000 dòng có cài sẵn khoảng trắng,
// ô rỗng, inf/NaN, cột hằng, cột trống: số liệu phải giống hệt cách cũ (mỗi phép kiểm tra quét một lần).
test("header statistics and the Inspector give the same numbers with fewer scans as with a scan per check", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    const workspace = await import("/src/engine/workspace.js");
    const stats = await import("/src/engine/stats.js");
    // Repeated words with padding, empty strings and gaps; numbers and dates kept as text; a
    // number column with inf and NaN; a constant column; an empty one.
    await engine.exec(`CREATE OR REPLACE TABLE stats_probe AS
      SELECT range AS id,
             ['North', ' South', 'East', '', NULL, 'West'][range % 6 + 1] AS region,
             CASE WHEN range % 50 = 0 THEN 'n/a' ELSE CAST(range % 97 AS VARCHAR) END AS amount_text,
             CASE WHEN range % 40 = 0 THEN NULL ELSE strftime(DATE '2024-01-01' + CAST(range % 300 AS INTEGER), '%Y-%m-%d') END AS day_text,
             CASE WHEN range = 7 THEN 'inf'::DOUBLE WHEN range = 8 THEN 'nan'::DOUBLE WHEN range % 9 = 0 THEN NULL ELSE (range % 1000) * 1.25 END AS price,
             DATE '2023-06-01' + CAST(range % 500 AS INTEGER) AS day,
             range % 3 = 0 AS flag,
             42 AS constant,
             CAST(NULL AS INTEGER) AS empty,
             md5(CAST(range AS VARCHAR)) AS unique_text
      FROM range(6000)`);
    const dataset = (await workspace.syncDatasets()).find((item) => item.table_name === "stats_probe");
    const columns = await workspace.tableColumns("stats_probe");
    // Histogram ranges read with the counts, against a query of their own as before.
    const together = await stats.headerStats("stats_probe", columns);
    const each = await stats.headerStats("stats_probe", columns, { foldRanges: false });
    // The Inspector's text checks, row by row as before, against what it reports now.
    const report = await workspace.inspectDataset(dataset.id);
    const textChecks = [];
    for (const name of ["region", "amount_text", "day_text", "unique_text"]) {
      const text = `CAST("${name}" AS VARCHAR)`;
      const [avgLen, minLen, maxLen, empty, low, high] = (
        await engine.query(`SELECT avg(length(${text})), min(length(${text})), max(length(${text})),
                                   count(*) FILTER (WHERE ${text} = ''), min(${text}), max(${text}) FROM stats_probe`)
      ).rows[0];
      const detail = report.columns.find((column) => column.name === name);
      textChecks.push({
        name,
        expected: [Number(avgLen), Number(minLen), Number(maxLen), Number(empty), low, high],
        found: [detail.avg_length, detail.min_length, detail.max_length, detail.empty_strings, detail.min, detail.max],
      });
    }
    return { together, each, textChecks, problems: report.problems.map((problem) => `${problem.id} ${problem.count}`).sort() };
  });
  expect(result.together).toEqual(result.each);
  expect(result.together.find((column) => column.name === "price").histogram.length).toBe(12);
  expect(result.together.find((column) => column.name === "constant").histogram).toHaveLength(1);
  for (const check of result.textChecks) {
    // The Inspector shows the mean length to two decimals.
    expect(Math.abs(check.found[0] - check.expected[0]), check.name).toBeLessThanOrEqual(0.005 + 1e-9);
    expect(check.found.slice(1), check.name).toEqual(check.expected.slice(1));
  }
  expect(result.problems).toEqual(
    expect.arrayContaining(["nulls:region 1000", "type:amount_text:numeric 120", "type:day_text:date 0", "constant:constant 6000"]),
  );
});

// Script nhiều câu chạy lần lượt từng câu; câu sai báo lỗi gọn, có nêu tên cột sai; kết quả SELECT lưu được
// thành bảng mới, câu không phải SELECT thì bị từ chối; lịch sử ghi đúng câu thành công và câu lỗi.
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

// Xuất bảng ra CSV, Parquet, JSON, Excel rồi nhập lại từng file: dữ liệu phải y như cũ (kể cả chữ có dấu "Bình").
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

// Inspector tìm đúng các lỗi cài sẵn (1 dòng trùng, 2 ô thiếu, giá trị thừa khoảng trắng); điểm sức khoẻ
// nằm giữa 0 và 100; câu SQL gợi ý sửa chỉ là SELECT, không đụng vào dữ liệu gốc.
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
  // Three simple ratios and no weights: 13 of 15 cells filled, 4 of 5 rows distinct, 4 of 5 region values
  // without a problem. The score is the lowest of the three.
  expect(report.health).toEqual({ score: 80, completeness: 87, uniqueness: 80, consistency: 80 });
  expect(new Set(report.queries)).toEqual(new Set(["SELECT"]));
});

// Chuyển bảng vào thư mục và đổi tên; xoá thư mục thì bảng không mất mà về lại thư mục mặc định "General".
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

// Gợi ý tối ưu: chỉ báo những mẫu đo được là chậm trong DuckDB-WASM (sắp xếp cả kết quả lớn, DISTINCT trên
// mọi cột của bảng lớn) và phép nối chéo; không báo SELECT *, thiếu LIMIT hay LIKE '%x', vì trình soạn chỉ đọc
// một trang kết quả và DuckDB thử mọi giá trị của LIKE dù kí tự đại diện ở đâu; không báo câu ghi dữ liệu.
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
      sorted: ids("SELECT c1 FROM orders ORDER BY c2"),
      sortedTop: ids("SELECT c1 FROM orders ORDER BY c2 LIMIT 10"),
      sortedSmall: ids("SELECT * FROM customers ORDER BY c1"),
      distinct: ids("SELECT DISTINCT * FROM orders"),
      distinctSmall: ids("SELECT DISTINCT * FROM customers"),
      grouped: ids("SELECT c1, c2, count(*) FROM orders GROUP BY c1, c2"),
      cross: ids("SELECT * FROM orders, customers"),
      wildcard: ids("SELECT c1 FROM orders WHERE c2 LIKE '%x'"),
      write: ids("DELETE FROM orders"),
    };
  });
  expect(result.everything).toEqual([]);
  expect(result.sorted).toEqual(["order"]);
  expect(result.sortedTop).toEqual([]);
  expect(result.sortedSmall).toEqual([]);
  expect(result.distinct).toEqual(["distinct"]);
  expect(result.distinctSmall).toEqual([]);
  expect(result.grouped).toEqual([]);
  expect(result.cross).toEqual(["cross"]);
  expect(result.wildcard).toEqual([]);
  expect(result.write).toEqual([]);
});

// Giả lập động cơ DuckDB bị sập giữa lúc chạy truy vấn: truy vấn đó báo lỗi rõ ràng; lần gọi sau tự khởi
// động lại động cơ và bảng đã lưu vẫn còn.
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

// Trình duyệt không tải được tệp worker của DuckDB theo đường dẫn (vd: bị chặn): app chạy worker từ bộ nhớ,
// động cơ vẫn khởi động được và bảng đã lưu vẫn còn.
test("a worker the browser will not load by its address runs from memory, and the engine starts with the saved tables", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    await engine.exec("CREATE OR REPLACE TABLE load_kept AS SELECT 7 AS x");
    await engine.checkpoint();
    const handle = await engine.database();
    handle.worker.dispatchEvent(new ErrorEvent("error", { message: "simulated crash" }));
    await handle.failed.catch(() => {});
    // Every engine worker loaded by its address gets a script that is not there, as a
    // browser profile that keeps it from loading would leave it.
    const RealWorker = window.Worker;
    const loads = { address: 0, memory: 0 };
    window.Worker = class extends RealWorker {
      constructor(url, options) {
        if (/duckdb-browser-(eh|mvp)\.worker\.js/.test(String(url))) {
          loads.address += 1;
          url = "/missing/duckdb-browser-eh.worker.js";
        } else if (String(url).startsWith("blob:")) {
          loads.memory += 1;
        }
        super(url, options);
      }
    };
    const errors = [];
    const stop = engine.onEngineStatus((status) => status.error && errors.push(status.error));
    try {
      const kept = await engine.query("SELECT x FROM load_kept");
      const restarted = await engine.database();
      return { kept: kept.rows, loads, errors, state: engine.engineStatus().state, persistent: restarted.persistent };
    } finally {
      stop();
      window.Worker = RealWorker;
    }
  });
  expect(result.kept).toEqual([[7]]);
  expect(result.loads.address).toBeGreaterThanOrEqual(1);
  expect(result.loads.memory).toBeGreaterThanOrEqual(1);
  expect(result.errors.filter((error) => error.includes("could not start"))).toEqual([]);
  expect(result.state).toBe("ready");
  expect(result.persistent).toBe(true);
});

// Động cơ không khởi động được khi mất mạng (vd: máy vừa ngủ dậy): có mạng lại thì tự khởi động lại,
// bảng đã lưu vẫn còn.
test("an engine that could not start starts again by itself when the network is back", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    await engine.exec("CREATE OR REPLACE TABLE wake_kept AS SELECT 9 AS x");
    await engine.checkpoint();
    const handle = await engine.database();
    handle.worker.dispatchEvent(new ErrorEvent("error", { message: "simulated crash" }));
    await handle.failed.catch(() => {});
    // While the network is away, as after the computer sleeps, no engine worker loads, by its
    // address or from memory.
    const RealWorker = window.Worker;
    let away = true;
    window.Worker = class extends RealWorker {
      constructor(url, options) {
        const engineWorker = /duckdb-browser-(eh|mvp)\.worker\.js/.test(String(url)) || String(url).startsWith("blob:");
        if (away && engineWorker) url = "/missing/duckdb-browser-eh.worker.js";
        super(url, options);
      }
    };
    try {
      const failure = await engine.database().then(() => null, (error) => error.message);
      const stateWhileAway = engine.engineStatus().state;
      away = false;
      const ready = new Promise((resolve) => {
        const stop = engine.onEngineStatus((status) => {
          if (status.state !== "ready") return;
          stop();
          resolve();
        });
      });
      window.dispatchEvent(new Event("online"));
      await ready;
      const kept = await engine.query("SELECT x FROM wake_kept");
      return { failure, stateWhileAway, kept: kept.rows, persistent: (await engine.database()).persistent };
    } finally {
      window.Worker = RealWorker;
    }
  });
  expect(result.failure).toContain("could not start");
  expect(result.stateWhileAway).toBe("failed");
  expect(result.kept).toEqual([[9]]);
  expect(result.persistent).toBe(true);
});

// Truy vấn có giới hạn 1 giây (như khi trợ lý chạy): quá giờ thì bị dừng với lỗi QueryStopped,
// kết nối vẫn dùng tiếp được ngay sau đó.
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

// Lỗi từng gặp khi chạy Spider: CHECKPOINT chen vào giữa truy vấn có giới hạn thời gian làm treo động cơ.
// Chạy 20 lượt hai việc cùng lúc: CHECKPOINT phải chờ đến lượt, truy vấn luôn trả đúng 15.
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

// Truy vấn nặng không chịu dừng khi được yêu cầu (một bước join chạy hàng phút): app khởi động lại động cơ
// để dừng nó trong vòng 10 giây; bảng đã lưu vẫn còn.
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

// Tìm quan hệ giữa các bảng từ dữ liệu (không có khoá ngoại khai báo): ra đúng 5 cặp, không nhận nhầm cột
// chỉ tình cờ trùng giá trị (quantity). Lượt sửa lỗi gửi cho mô hình có cấu trúc và quan hệ, không lộ giá trị nào.
test("relationships between tables are found in their data, and the repair round shows them without any value", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    const workspace = await import("/src/engine/workspace.js");
    const relations = await import("/src/engine/relations.js");
    const agent = await import("/src/assistant/agent.js");
    const tables = {
      customers: "SELECT range AS id, 'c' || range AS name FROM range(1, 31)",
      // quantity's values are customer ids too, but nothing in its name points at customers
      orders: "SELECT range AS order_id, 1 + (range % 25) AS customer_id, 1 + (range % 3) AS quantity FROM range(1, 101)",
      country: "SELECT * FROM (VALUES ('VNM', 'Viet Nam'), ('FRA', 'France'), ('JPN', 'Japan')) v(Code, Name)",
      city: "SELECT * FROM (VALUES ('Hanoi', 'VNM'), ('Hue', 'VNM'), ('Paris', 'FRA')) v(Name, CountryCode)",
      // text that holds numbers, against a number key
      stadium: "SELECT range AS Stadium_ID, 'S' || range AS Location FROM range(1, 6)",
      concert: "SELECT * FROM (VALUES (1, '1'), (2, '3'), (3, '3')) v(concert_ID, Stadium_ID)",
      // one dirty value among thirty is allowed, one among three is not
      player: "SELECT range AS player_id FROM range(1, 41)",
      ranking: "SELECT CASE WHEN range = 0 THEN 999 ELSE range END AS player_id, range AS week FROM range(0, 30)",
      shop: "SELECT range AS shop_id FROM range(1, 11)",
      hiring: "SELECT * FROM (VALUES (1), (2), (99)) v(shop_id)",
      // a table's own key named after it refers to no other table
      student: "SELECT range AS student_id FROM range(1, 11)",
      student_enrolment: "SELECT range AS student_enrolment_id, 1 + range % 10 AS student_id FROM range(1, 9)",
    };
    for (const [name, sql] of Object.entries(tables)) await engine.exec(`CREATE OR REPLACE TABLE "${name}" AS ${sql}`);
    const datasets = (await workspace.syncDatasets()).filter((item) => item.table_name in tables);
    const found = await relations.findRelationships(datasets);
    const links = found.map((item) => `${item.from.table}.${item.from.column}->${item.to.table}.${item.to.column}`).sort();
    const concertJoin = found.find((item) => item.from.table === "concert")?.join;

    const sql = "SELECT avg(CAST(Location AS INTEGER)) FROM stadium";
    const error = await workspace.runQuery({ sql, limit: 10, record_history: false }).then(() => "", (problem) => problem.message);
    const content = agent.repairMessages({ sql, error, tables: datasets, relationships: found }).map((message) => message.content).join("\n");
    const suggestion = agent.withoutValues('Scalar Function with name datedif does not exist!\nDid you mean "datediff"?', "SELECT datedif(1)", datasets);
    // The first prompt carries the same join conditions; one table alone, or none found, leaves it as before.
    const prompt = agent.systemPrompt(datasets, await agent.relationshipsFor(datasets));
    const plain = agent.systemPrompt(datasets, []);
    const inline = agent.systemPrompt(datasets, found, "inline");
    const single = await agent.relationshipsFor(datasets.filter((item) => item.table_name === "orders"));
    return { links, concertJoin, error, content, suggestion, prompt, plain, inline, single };
  });
  expect(result.links).toEqual([
    "city.CountryCode->country.Code",
    "concert.Stadium_ID->stadium.Stadium_ID",
    "orders.customer_id->customers.id",
    "ranking.player_id->player.player_id",
    "student_enrolment.student_id->student.student_id",
  ]);
  expect(result.concertJoin).toBe('TRY_CAST("concert"."Stadium_ID" AS BIGINT) = "stadium"."Stadium_ID"');
  // DuckDB's error names a value from the table; the repair round must not.
  expect(result.error).toContain("'S1'");
  expect(result.content).not.toContain("S1");
  expect(result.content).toContain("'…'");
  expect(result.content).toContain('"stadium" (5 rows): "Stadium_ID" BIGINT, "Location" VARCHAR');
  expect(result.content).toContain('- "orders"."customer_id" = "customers"."id"');
  for (const value of ["Viet Nam", "Hanoi", "VNM", "999"]) expect(result.content).not.toContain(value);
  expect(result.suggestion).toContain('"datediff"');
  expect(result.prompt).toContain('Joins (found in the data');
  expect(result.prompt).toContain('- "orders"."customer_id" = "customers"."id"');
  expect(result.prompt).toContain('- "city"."CountryCode" = "country"."Code"');
  for (const value of ["Viet Nam", "Hanoi", "VNM", "999", "S1"]) expect(result.prompt).not.toContain(value);
  expect(result.plain).not.toContain("Joins");
  // The inline style marks the referencing column instead of listing join conditions.
  expect(result.inline).toContain('"CountryCode" VARCHAR → "country"."Code"');
  expect(result.inline).toContain('"customer_id" BIGINT → "customers"."id"');
  expect(result.inline).not.toContain("Joins (");
  for (const value of ["Viet Nam", "Hanoi", "VNM", "999", "S1"]) expect(result.inline).not.toContain(value);
  expect(result.single).toEqual([]);
});

// Sửa tại máy, không hỏi lại mô hình: cột lấy nhầm bảng trong phép nối được chuyển sang bảng duy nhất có cột đó,
// chuỗi viết trong ngoặc kép kiểu SQLite được đổi sang nháy đơn; trường hợp có hơn một cách hiểu thì để nguyên.
test("a column taken from the wrong table of a join, and a string in double quotes, are fixed from DuckDB's error alone", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    const workspace = await import("/src/engine/workspace.js");
    const agent = await import("/src/assistant/agent.js");
    const tables = {
      maker: "SELECT * FROM (VALUES (1, 'amc', 'USA'), (2, 'volvo', 'Sweden')) v(Id, Maker, Country)",
      model: "SELECT * FROM (VALUES (1, 'gremlin', 1), (2, 'amc-x', 1), (3, '240', 2)) v(ModelId, Model, MakerId)",
      car: "SELECT * FROM (VALUES (1, 'gremlin', 18.0), (2, '240', 25.5), (3, 'amc-x', 21.0)) v(CarId, Model, MPG)",
    };
    for (const [name, sql] of Object.entries(tables)) await engine.exec(`CREATE OR REPLACE TABLE "${name}" AS ${sql}`);
    const datasets = (await workspace.syncDatasets()).filter((item) => item.table_name in tables);
    const run = (sql) => workspace.runQuery({ sql, limit: 10, timeoutMs: 10_000, source: "assistant", record_history: false });
    const errorOf = (sql) => run(sql).then(() => "", (problem) => problem.message);
    const fixAndRun = async (sql) => {
      const error = await errorOf(sql);
      const fixed = agent.fixQueryLocally(sql, error, datasets);
      return { error, fixed, rows: fixed ? (await run(fixed.sql)).rows : null };
    };
    // T2 (maker) has no Model; only T1 (model) has it. The string 'T2.Model' in the query stays.
    const wrongTable = await fixAndRun(
      "SELECT T2.Model, T2.\"Model\" AS again FROM model AS T1 JOIN maker AS T2 ON T1.MakerId = T2.Id WHERE T2.Maker <> 'T2.Model' ORDER BY T1.ModelId",
    );
    // A double-quoted string, as SQLite reads it, compared and in an IN list; the selected "Country" stays a name.
    const doubleQuoted = await fixAndRun('SELECT "Country", Maker FROM maker WHERE Country != "USA" AND Maker IN ("volvo", "saab")');
    // Two other tables have Model: no single reading, so nothing is changed.
    const twoOwners = await errorOf("SELECT m.Model FROM model JOIN car ON model.Model = car.Model JOIN maker m ON m.Id = model.MakerId");
    const twoOwnersFixed = agent.fixQueryLocally(
      "SELECT m.Model FROM model JOIN car ON model.Model = car.Model JOIN maker m ON m.Id = model.MakerId",
      twoOwners,
      datasets,
    );
    // Joined on a column the second table lacks: moving it would join T1.Model to itself, so it is left alone.
    const selfJoinSql = "SELECT T1.Model FROM model AS T1 JOIN maker AS T2 ON T1.Model = T2.Model";
    const selfJoin = agent.fixQueryLocally(selfJoinSql, await errorOf(selfJoinSql), datasets);
    // A misspelt column selected in double quotes is not a string compared with anything.
    const misspelt = await errorOf('SELECT "Contry" FROM maker');
    const misspeltFixed = agent.fixQueryLocally('SELECT "Contry" FROM maker', misspelt, datasets);
    const aliases = [...agent.tablesInQuery("SELECT 1 FROM model m JOIN maker ON m.MakerId = maker.Id WHERE x IN (SELECT 1 FROM car AS c)", datasets)].map(
      ([alias, { table }]) => `${alias}:${table.table_name}`,
    );
    return { wrongTable, doubleQuoted, twoOwners, twoOwnersFixed, selfJoin, misspelt, misspeltFixed, aliases };
  });
  expect(result.selfJoin).toBeNull();
  expect(result.wrongTable.error).toContain('Table "T2" does not have a column named "Model"');
  expect(result.wrongTable.fixed).toEqual({
    sql: "SELECT T1.Model, T1.\"Model\" AS again FROM model AS T1 JOIN maker AS T2 ON T1.MakerId = T2.Id WHERE T2.Maker <> 'T2.Model' ORDER BY T1.ModelId",
    rule: "column moved to its table",
  });
  expect(result.wrongTable.rows).toEqual([["gremlin", "gremlin"], ["amc-x", "amc-x"], ["240", "240"]]);
  expect(result.doubleQuoted.error).toContain('Referenced column "USA" not found');
  expect(result.doubleQuoted.fixed.sql).toBe(`SELECT "Country", Maker FROM maker WHERE Country != 'USA' AND Maker IN ('volvo', 'saab')`);
  expect(result.doubleQuoted.rows).toEqual([["Sweden", "volvo"]]);
  expect(result.twoOwners).toContain('does not have a column named "Model"');
  expect(result.twoOwnersFixed).toBeNull();
  expect(result.misspelt).toContain('Referenced column "Contry" not found');
  expect(result.misspeltFixed).toBeNull();
  expect(result.aliases).toEqual(["m:model", "maker:maker", "c:car"]);
});

// Self-consistency: viết nhiều câu trả lời (câu đầu ở temperature 0, các câu sau lấy mẫu), chạy câu lệnh đầu của mỗi
// câu và chọn câu có kết quả được nhiều câu khác cùng ra nhất; câu lỗi không được bỏ phiếu; hoà thì giữ câu temperature 0.
test("with several answers, the one whose result most of them agree on is kept, and failing queries have no vote", async ({ page }) => {
  // A stand-in Ollama: the answer at temperature 0 counts every row; sampled answers depend on their seed.
  const asked = [];
  const answers = {
    greedy: "1. Rows\n```sql\nSELECT count(*) FROM pets\n```",
    1: "1. Cats\n```sql\nSELECT count(*) AS n FROM pets WHERE kind = 'cat'\n```",
    2: "1. Cats\n```sql\nSELECT count(*) FROM pets WHERE kind = 'cat'\n```",
    3: "1. Cats\n```sql\nSELECT count(*) FROM pet WHERE kind = 'cat'\n```", // no table "pet": no vote
    4: "1. Rows\n```sql\nSELECT count(*) FROM pets\n```",
    5: "1. Cats\n```sql\nSELECT count(kind) FROM pets WHERE kind = 'cat'\n```",
  };
  await page.route("http://ollama.test/api/chat", async (route) => {
    const body = JSON.parse(route.request().postData());
    asked.push({ temperature: body.options.temperature, seed: body.options.seed ?? null });
    const text = body.options.temperature === 0 ? answers.greedy : answers[body.options.seed];
    await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: `${JSON.stringify({ message: { content: text }, done: false })}\n${JSON.stringify({ done: true })}\n` });
  });
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    const workspace = await import("/src/engine/workspace.js");
    const agent = await import("/src/assistant/agent.js");
    await engine.exec("CREATE OR REPLACE TABLE pets AS SELECT * FROM (VALUES ('cat'), ('cat'), ('dog')) v(kind)");
    const tables = (await workspace.syncDatasets()).filter((item) => item.table_name === "pets");
    const llm = { provider: "ollama", model: "stand-in", baseUrl: "http://ollama.test" };
    const ask = (samples) => agent.askAssistant({ llm, message: "How many cats are there?", history: [], tables, samples });
    const shown = [];
    const many = await agent.askAssistant({ llm, message: "How many cats are there?", history: [], tables, samples: 6, onDelta: (piece, full) => shown.push(full) });
    const tie = await ask(5); // seeds 1-4: two say 2 (one with a column name), one fails, two say 3 with the greedy one
    const one = await ask(1);
    const summary = (out) => ({ sql: out.queries[0]?.sql, rows: out.queries[0]?.result?.rows.map((row) => row.map(Number)), vote: out.context.vote || null });
    return { many: summary(many), tie: summary(tie), one: summary(one), lastShown: shown[shown.length - 1] };
  });
  // Six answers: 2 cats (seeds 1, 2, 5) beats 3 rows (greedy, seed 4); seed 3's query fails.
  expect(result.many.sql).toBe("SELECT count(*) AS n FROM pets WHERE kind = 'cat'");
  expect(result.many.rows).toEqual([[2]]);
  expect(result.many.vote).toEqual({ answers: 6, ran: 5, agreeing: 3, groups: 2, chosen: 1 });
  // The reply shown is the one chosen.
  expect(result.lastShown).toContain("WHERE kind = 'cat'");
  // Five answers: 2 against 2, so the answer at temperature 0 stays.
  expect(result.tie.sql).toBe("SELECT count(*) FROM pets");
  expect(result.tie.vote.chosen).toBe(0);
  expect(result.one.vote).toBeNull();
  // The first answer of each question is at temperature 0; the others are sampled with seeds 1, 2, …
  expect(asked.slice(0, 6)).toEqual([{ temperature: 0, seed: null }, ...[1, 2, 3, 4, 5].map((seed) => ({ temperature: 0.7, seed }))]);
  expect(asked.length).toBe(6 + 5 + 1);
});

// Few-shot động: chọn vài ví dụ (câu hỏi + SQL) ở các CSDL khác có dạng câu hỏi gần nhất, sau khi che tên bảng/cột,
// số và giá trị; không có ví dụ nào đủ gần thì lời nhắc giữ nguyên.
test("worked examples from other databases are picked by the form of the question, and leave the prompt unchanged when none is close", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const examples = await import("/src/assistant/examples.js");
    const agent = await import("/src/assistant/agent.js");
    const tables = [
      { table_name: "ship", row_count: 10, columns: [{ name: "Ship_ID", type: "BIGINT" }, { name: "Name", type: "VARCHAR" }, { name: "Tonnage", type: "BIGINT" }, { name: "Nationality", type: "VARCHAR" }] },
    ];
    const masked = examples.maskQuestion('How many ships from "Japan" have a tonnage above 2000?', examples.schemaWords(tables));
    const counting = await examples.examplesFor("How many ships have a tonnage above 2000?", tables, 3);
    const grouping = await examples.examplesFor("What is the average tonnage of ships for each nationality?", tables, 3);
    const unrelated = await examples.examplesFor("xin chào bạn khỏe không", tables, 3);
    const withExamples = agent.systemPrompt(tables, [], "list", counting);
    const without = agent.systemPrompt(tables, [], "list", []);
    const exact = agent.systemPrompt(tables, [], "list", [], { exactColumns: true });
    return { masked, counting, grouping, unrelated, withExamples, without, exact };
  });
  expect(result.masked).toEqual(["how", "many", "<name>", "from", "<value>", "have", "<name>", "above", "<number>"]);
  expect(result.counting.length).toBe(3);
  for (const item of result.counting) expect(item.score).toBeGreaterThanOrEqual(0.2);
  // Between them they show the question's form: a count, and a comparison.
  expect(result.counting.some((item) => /count\s*\(/i.test(item.sql))).toBe(true);
  expect(result.counting.some((item) => />/.test(item.sql))).toBe(true);
  expect(result.grouping.some((item) => /avg\(/i.test(item.sql) && /group by/i.test(item.sql))).toBe(true);
  expect(result.unrelated).toEqual([]);
  expect(result.withExamples).toContain("Examples (other databases, not the user's):");
  expect(result.withExamples).toContain(`Question: ${result.counting[0].question}\nSQL: ${result.counting[0].sql}`);
  expect(result.withExamples.indexOf("Examples (other")).toBeLessThan(result.withExamples.indexOf("Tables:\n"));
  expect(result.without).not.toContain("Examples (other");
  expect(result.without).not.toContain("Follow their form");
  // The rule asking the first query for only the columns the question names, when it is on.
  expect(result.exact).toContain("The first query selects exactly what the question asks for");
  expect(result.without).not.toContain("selects exactly what");
});

// Mô hình viết tên cột có dấu cách mà quên ngoặc kép (vd: annual leave entitlement): app tự thêm ngoặc trước
// khi chạy, không sửa trong chú thích và chuỗi; lỗi của DuckDB hiện ra dạng chữ dễ đọc.
test("a column name with spaces the model left unquoted is quoted before its query runs, and DuckDB's error reads as text", async ({ page }) => {
  const result = await page.evaluate(async () => {
    const engine = await import("/src/engine/duckdb.js");
    const workspace = await import("/src/engine/workspace.js");
    const agent = await import("/src/assistant/agent.js");
    await engine.exec(
      `CREATE OR REPLACE TABLE staff AS SELECT * FROM (VALUES ('Ann', 'Sales', DATE '2020-01-05', 12), ('Binh', 'Sales', DATE '2021-03-01', 14), ('Chi', 'IT', DATE '2019-07-15', 18)) v("Employee Name", "Department", "Join Date", "Annual Leave Entitlement")`,
    );
    const datasets = (await workspace.syncDatasets()).filter((item) => item.table_name === "staff");
    const written =
      "SELECT Department, SUM(annual leave entitlement) AS leave_days, min(s.Join  Date) AS joined -- Annual Leave Entitlement\n" +
      "FROM staff s WHERE \"Employee Name\" <> 'Annual Leave Entitlement' GROUP BY Department ORDER BY Department";
    const quoted = agent.quoteNames(written, datasets);
    // The assistant's way of running a query (in steps, with a time limit).
    const run = (sql) => workspace.runQuery({ sql, limit: 10, timeoutMs: 10_000, source: "assistant", record_history: false });
    const before = await run(written).then(() => "", (problem) => problem.message);
    const after = await run(quoted);
    return { quoted, before, rows: after.rows.map((row) => [row[0], Number(row[1])]) };
  });
  expect(result.quoted).toBe(
    'SELECT Department, SUM("Annual Leave Entitlement") AS leave_days, min(s."Join Date") AS joined -- Annual Leave Entitlement\n' +
      "FROM staff s WHERE \"Employee Name\" <> 'Annual Leave Entitlement' GROUP BY Department ORDER BY Department",
  );
  expect(result.before).toMatch(/^Parser Error: syntax error at or near/);
  expect(result.before).not.toContain("exception_type");
  expect(result.rows).toEqual([["IT", 18], ["Sales", 26]]);
});
