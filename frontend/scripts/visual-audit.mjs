/* Screenshots of every workbench view on desktop and mobile, plus an overflow
 * check, against a running frontend and backend.
 *
 *   UI_AUDIT_URL     frontend address (default http://127.0.0.1:5173)
 *   UI_AUDIT_OUTPUT  where screenshots go (default: <tmp>/p170-ui-audit)
 *   UI_AUDIT_SAMPLE  a bundled sample to import when the workspace is empty
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const baseUrl = process.env.UI_AUDIT_URL || "http://127.0.0.1:5173";
const outputDir = process.env.UI_AUDIT_OUTPUT || path.join(os.tmpdir(), "p170-ui-audit");
const sampleName = process.env.UI_AUDIT_SAMPLE || "Student Performance Dataset";
const session = {
  id: "da_analyst",
  username: "da",
  role: "da",
  displayName: "Data Analyst",
  signedInAt: new Date().toISOString(),
};
const VIEWS = ["Preview", "SQL", "Notebook", "Profile"];
const PAGES = ["Review center", "History", "Settings"];

fs.mkdirSync(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true });

try {
  const login = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await login.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await login.locator(".login-shell").waitFor({ timeout: 30000 });
  await login.screenshot({ path: path.join(outputDir, "desktop-login.png"), fullPage: true });

  const admin = await authenticatedPage({ width: 1440, height: 960 }, { ...session, id: "admin_auditor", role: "admin", displayName: "Admin Auditor" });
  await admin.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await admin.locator(".role-soon-shell").waitFor({ timeout: 30000 });
  await admin.screenshot({ path: path.join(outputDir, "desktop-role-admin.png"), fullPage: true });

  const results = {};
  for (const [device, viewport] of [["desktop", { width: 1440, height: 960 }], ["mobile", { width: 390, height: 844 }]]) {
    const page = await authenticatedPage(viewport);
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.locator(".wb-shell").waitFor({ timeout: 30000 });
    await selectTable(page);
    results[device] = [];

    for (const view of VIEWS) {
      await page.getByRole("tab", { name: view, exact: true }).click();
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(outputDir, `${device}-${view.toLowerCase()}.png`) });
      results[device].push(await measure(page, view));
    }

    await page.getByRole("tab", { name: "Preview", exact: true }).click();
    await page.getByRole("button", { name: "Inspector" }).click();
    await page.locator(".wb-health").waitFor({ timeout: 30000 }).catch(() => console.warn("Inspector did not load in 30 s."));
    await page.screenshot({ path: path.join(outputDir, `${device}-inspector.png`) });
    await page.getByRole("button", { name: "Close inspector" }).click();

    for (const name of PAGES) {
      await openRail(page);
      await page.locator(".wb-foot-link", { hasText: name }).click();
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(outputDir, `${device}-${name.toLowerCase().replace(/ /g, "-")}.png`), fullPage: true });
      results[device].push(await measure(page, name));
      await page.getByRole("button", { name: "Back to workspace" }).click();
    }

    await openRail(page);
    await page.getByRole("button", { name: "Import from cloud or database" }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(outputDir, `${device}-import.png`) });
    await page.keyboard.press("Escape");
  }

  const overflowing = Object.entries(results).flatMap(([device, rows]) => rows.filter((row) => row.horizontalOverflow).map((row) => `${device}/${row.view}`));
  console.log(JSON.stringify({ outputDir, results, overflowing }, null, 2));
  if (overflowing.length) process.exitCode = 1;
} finally {
  await browser.close();
}

async function authenticatedPage(viewport, authSession = session) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  await page.addInitScript((value) => {
    window.localStorage.setItem("profiling-agent.authSession", JSON.stringify(value));
  }, authSession);
  return page;
}

async function openRail(page) {
  // isVisible() does not wait, so wait for the shell to render first.
  await page.locator(".wb-sidebar").waitFor();
  const expand = page.getByRole("button", { name: "Expand sidebar" });
  if (await expand.isVisible()) await expand.click();
}

/* Select the first table, importing a bundled sample when there is none. */
async function selectTable(page) {
  await openRail(page);
  const table = page.locator(".wb-tree-row.item.dataset").first();
  try {
    await table.waitFor({ timeout: 5000 });
    await table.click();
  } catch {
    const expand = page.getByRole("button", { name: "Collapse sidebar" });
    if (page.viewportSize().width < 860 && (await expand.isVisible())) await expand.click();
    await page.getByRole("button", { name: new RegExp(sampleName) }).click();
  }
  await page.locator(".wb-grid tbody tr").first().waitFor({ timeout: 60000 });
}

async function measure(page, view) {
  return page.locator("body").evaluate((body, name) => ({
    view: name,
    viewportWidth: window.innerWidth,
    documentWidth: body.scrollWidth,
    horizontalOverflow: body.scrollWidth > window.innerWidth,
  }), view);
}
