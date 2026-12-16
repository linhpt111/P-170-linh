/* Kiểm thử trực tiếp: giao diện, máy chủ cầu nối thật (cổng 8000) và CSDL thật chạy cùng nhau.
 * Chỉ chạy khi đặt PLAYWRIGHT_LIVE=1; ba ca CSDL còn cần VDAGENT_TEST_DATABASES=1 và Docker
 * (tests/integration/docker-compose.yml). Cách chạy: xem scripts/run-tests.ps1. */

import path from "node:path";
import { expect, test } from "@playwright/test";
import { trackRuntimeErrors } from "./support/mockApi.js";

const apiBase = process.env.PLAYWRIGHT_API_BASE || "http://127.0.0.1:8000";
const USER_ID = "da_analyst";

test.skip(!process.env.PLAYWRIGHT_LIVE, "Set PLAYWRIGHT_LIVE=1 and provide PLAYWRIGHT_API_BASE.");

// Máy chủ cầu nối thật trả lời /health và danh sách nhà cung cấp mô hình; nạp file CSV, xem trước và chạy
// SQL trong trình duyệt mà không có lỗi.
test("live: the server answers, and a CSV loads, previews and queries in the browser", async ({ page, request }) => {
  test.setTimeout(120_000);
  const health = await request.get(`${apiBase}/health`);
  expect(health.ok()).toBeTruthy();
  const providers = await request.get(`${apiBase}/api/v1/ai/providers`);
  expect((await providers.json()).providers.map((item) => item.id)).toContain("openai");

  await page.addInitScript(() => window.localStorage.setItem("vdagent.tour.seen", "1"));
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.locator(".wb-sidebar").waitFor({ timeout: 90_000 });

  // The table is read by the browser's DuckDB; no upload reaches the server.
  const sample = path.resolve("public", "samples", "student_performance_dataset.csv");
  await page.locator('.wb-sidebar input[type="file"]:not([webkitdirectory])').setInputFiles(sample);
  await expect(page.locator(".wb-grid tbody tr").first()).toBeVisible({ timeout: 60_000 });

  await page.getByRole("tab", { name: "SQL", exact: true }).click();
  await page.getByRole("button", { name: /Execute/ }).click();
  await expect(page.locator(".wb-sql-results .wb-result-table tbody tr").first()).toBeVisible({ timeout: 60_000 });
  expect(runtimeErrors).toEqual([]);
});

/* With the throwaway servers of tests/integration/docker-compose.yml running
 * (and VDAGENT_TEST_DATABASES=1): each database type is connected through the
 * import dialog, a table is imported into the browser, and the SQL editor runs
 * a query live on the source. A writer account is refused first. */
const DATABASES = [
  { type: "PostgreSQL", port: "56432", schema: "public", defaultPort: "5432" },
  { type: "MySQL", port: "56306", schema: "shop", defaultPort: "3306" },
  { type: "MariaDB", port: "56307", schema: "shop", defaultPort: "3306" },
];

async function removeTestConnections(request, prefix) {
  const listed = await request.get(`${apiBase}/api/v1/connections`, { params: { user_id: USER_ID } });
  for (const item of (await listed.json()).filter((connection) => connection.name.startsWith(prefix))) {
    await request.delete(`${apiBase}/api/v1/connections/${item.id}`, { params: { user_id: USER_ID } });
  }
}

for (const db of DATABASES) {
  // Lần lượt với PostgreSQL, MySQL, MariaDB thật: tài khoản có quyền ghi bị từ chối; tài khoản chỉ đọc được
  // lưu (không lưu mật khẩu); nhập bảng orders vào trình duyệt rồi chạy SQL trực tiếp trên CSDL nguồn.
  test(`live: a ${db.type} source is connected, imported from and queried live`, async ({ page, request }) => {
    test.skip(!process.env.VDAGENT_TEST_DATABASES, "Needs the test databases (tests/integration/docker-compose.yml).");
    test.setTimeout(120_000);
    const name = `Live test ${db.type} ${Date.now()}`;
    try {
      await page.addInitScript(() => window.localStorage.setItem("vdagent.tour.seen", "1"));
      await page.goto("/", { waitUntil: "domcontentloaded", timeout: 90_000 });
      await page.locator(".wb-sidebar").waitFor({ timeout: 90_000 });

      await page.getByRole("button", { name: "Import from cloud or database" }).first().click();
      const dialog = page.getByRole("dialog", { name: "Import data" });
      await dialog.getByRole("button", { name: /^Database/ }).click();
      const existing = dialog.getByRole("combobox", { name: "Connection" });
      const typeSelect = dialog.getByRole("combobox", { name: "Database type" });
      await expect(existing.or(typeSelect)).toBeVisible();
      if (await existing.isVisible()) await existing.selectOption({ label: "+ New connection…" });

      const field = (label) => dialog.getByLabel(label, { exact: true });
      await typeSelect.selectOption({ label: db.type });
      await expect(field("Port")).toHaveValue(db.defaultPort);

      // A writer is refused, and nothing is saved.
      await field("Name").fill(name);
      await field("Host").fill("127.0.0.1");
      await field("Port").fill(db.port);
      await field("Database").fill("shop");
      await field("Username").fill("writer");
      await field("Password").fill("writer-pass");
      await dialog.getByRole("button", { name: /Test and save/ }).click();
      await expect(dialog.locator(".wb-error")).toContainText("can write to the database", { timeout: 30_000 });

      await field("Username").fill("reader");
      await field("Password").fill("reader-pass");
      await dialog.getByRole("button", { name: /Test and save/ }).click();

      // Saved without its password, so it is asked for on use.
      const secret = dialog.getByPlaceholder("Not stored for this connection");
      await expect(existing).toHaveValue(/.+/, { timeout: 30_000 });
      await secret.fill("reader-pass");
      await dialog.getByRole("button", { name: /Browse tables/ }).click();
      await dialog.getByRole("option", { name: new RegExp(`${db.schema}\\.\\s*orders`) }).click();
      await dialog.getByRole("button", { name: /^Import/ }).click();
      await expect(page.locator(".wb-grid tbody tr")).toHaveCount(3, { timeout: 60_000 });

      await page.getByRole("tab", { name: "SQL", exact: true }).click();
      await page.getByRole("combobox", { name: "Run on" }).selectOption({ label: `${db.type} · ${name}` });
      const ask = page.getByRole("dialog", { name: new RegExp(`Password for ${name}`) });
      await ask.getByLabel("Password").fill("reader-pass");
      await ask.getByRole("button", { name: "Connect" }).click();
      await page.locator(".cm-content").click();
      await page.keyboard.press("Control+a");
      await page.keyboard.type("SELECT region, count(*) AS orders FROM orders GROUP BY region ORDER BY region");
      await page.getByRole("button", { name: /Execute/ }).click();
      await expect(page.locator(".wb-sql-results .wb-result-table tbody tr")).toHaveCount(2, { timeout: 30_000 });
    } finally {
      await removeTestConnections(request, "Live test ");
    }
  });
}
