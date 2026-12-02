import path from "node:path";
import { expect, test } from "@playwright/test";
import { analystSession, trackRuntimeErrors } from "./support/mockApi.js";

const apiBase = process.env.PLAYWRIGHT_API_BASE || "http://127.0.0.1:8000";

test.skip(!process.env.PLAYWRIGHT_LIVE, "Set PLAYWRIGHT_LIVE=1 and provide PLAYWRIGHT_API_BASE.");

test("live backend health and CSV preview flow", async ({ page, request }) => {
  test.setTimeout(120_000);
  const health = await request.get(`${apiBase}/health`);
  expect(health.ok()).toBeTruthy();
  expect(await health.json()).toMatchObject({ status: "ok" });

  const runtimeErrors = trackRuntimeErrors(page);
  await page.addInitScript((session) => {
    window.localStorage.setItem("profiling-agent.authSession", JSON.stringify(session));
  }, analystSession);
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.getByRole("tab", { name: "Profile", exact: true }).click({ timeout: 90_000 });
  await expect(page.getByRole("heading", { name: "Choose a data source" })).toBeVisible({
    timeout: 90_000,
  });

  const sample = path.resolve("..", "dataset", "student_performance_dataset.csv");
  await page.locator('.dropzone input[type="file"]').first().setInputFiles(sample);
  await page.getByRole("button", { name: /Inspect .* source/ }).click();
  await expect(page.getByRole("heading", { name: "Select the columns to profile" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByRole("button", { name: "Continue to checks" })).toBeEnabled();
  expect(runtimeErrors).toEqual([]);
});
