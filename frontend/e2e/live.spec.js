import path from "node:path";
import { expect, test } from "@playwright/test";
import { trackRuntimeErrors } from "./support/mockApi.js";

const apiBase = process.env.PLAYWRIGHT_API_BASE || "http://127.0.0.1:8000";

test.skip(!process.env.PLAYWRIGHT_LIVE, "Set PLAYWRIGHT_LIVE=1 and provide PLAYWRIGHT_API_BASE.");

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
