import path from "node:path";
import { expect, test } from "@playwright/test";
import { trackRuntimeErrors } from "./support/mockApi.js";

const apiBase = process.env.PLAYWRIGHT_API_BASE || "http://127.0.0.1:8000";

test.skip(!process.env.PLAYWRIGHT_LIVE, "Set PLAYWRIGHT_LIVE=1 and provide PLAYWRIGHT_API_BASE.");

test("live backend: import a CSV, preview it and query it", async ({ page, request }) => {
  test.setTimeout(120_000);
  const health = await request.get(`${apiBase}/health`);
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toMatchObject({ status: "ok" });

  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.locator(".wb-sidebar").waitFor({ timeout: 90_000 });

  const sample = path.resolve("..", "dataset", "student_performance_dataset.csv");
  const imported = page.waitForResponse((response) => response.url().includes("/data/import/files"));
  await page.locator('.wb-sidebar input[type="file"]:not([webkitdirectory])').setInputFiles(sample);
  const [dataset] = await (await imported).json();
  try {
    await expect(page.locator(".wb-grid tbody tr").first()).toBeVisible({ timeout: 60_000 });

    await page.getByRole("tab", { name: "SQL", exact: true }).click();
    await page.getByRole("button", { name: /Execute/ }).click();
    await expect(page.locator(".wb-sql-results .wb-result-table tbody tr").first()).toBeVisible({ timeout: 60_000 });
    expect(runtimeErrors).toEqual([]);
  } finally {
    // Leave the workspace as it was.
    await request.delete(`${apiBase}/api/v1/data/datasets/${dataset.id}?user_id=${encodeURIComponent(dataset.user_id)}`);
  }
});
