import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const baseUrl = process.env.UI_AUDIT_URL || "http://127.0.0.1:5173";
const outputDir = process.env.UI_AUDIT_OUTPUT || path.join(os.tmpdir(), "p170-ui-audit");
const sampleFile = process.env.UI_AUDIT_SAMPLE || path.resolve("..", "dataset", "student_performance_dataset.csv");
const session = {
  id: "da_analyst",
  username: "da",
  role: "da",
  displayName: "Data Analyst",
  signedInAt: new Date().toISOString(),
};

fs.mkdirSync(outputDir, { recursive: true });

const browser = await chromium.launch({ headless: true });

try {
  const login = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
  await navigateAndWait(login, baseUrl, ".login-shell");
  await login.screenshot({ path: path.join(outputDir, "desktop-login.png"), fullPage: true });

  const admin = await createAuthenticatedPage(browser, { width: 1440, height: 960 }, {
    ...session,
    id: "admin_auditor",
    username: "admin",
    role: "admin",
    displayName: "Admin Auditor",
  });
  await navigateAndWait(admin, baseUrl, ".role-soon-shell");
  await admin.screenshot({ path: path.join(outputDir, "desktop-role-admin.png"), fullPage: true });

  const desktop = await createAuthenticatedPage(browser, { width: 1440, height: 960 });
  const desktopResults = [];

  for (const view of ["dashboard", "workspaces", "workspace", "reports", "agent", "review", "history", "tests", "settings"]) {
    const query = view === "dashboard" ? "" : `?view=${view}`;
    await navigateAndWait(desktop, `${baseUrl}/${query}`);
    await desktop.screenshot({ path: path.join(outputDir, `desktop-${view}.png`), fullPage: true });
    desktopResults.push(await measurePage(desktop, view));
  }

  await navigateAndWait(desktop, `${baseUrl}/?view=workspaces`);
  const openWorkspaceButton = desktop.locator(".workspace-open-button").first();
  if (await openWorkspaceButton.count()) {
    await openWorkspaceButton.click();
    await desktop.locator("body").waitFor({ state: "visible" });
    const firstWorkspaceFolder = desktop.locator(".workspace-folder-row").first();
    try {
      await firstWorkspaceFolder.waitFor({ state: "visible", timeout: 30000 });
    } catch {
      console.warn("Workspace library did not finish loading within 30 seconds.");
    }
    const workspaceUrl = desktop.url();
    await desktop.screenshot({ path: path.join(outputDir, "desktop-workspace-items.png"), fullPage: true });
    await desktop.setViewportSize({ width: 1920, height: 1080 });
    await desktop.screenshot({ path: path.join(outputDir, "wide-workspace-items.png"), fullPage: true });
    await desktop.setViewportSize({ width: 390, height: 844 });
    await desktop.screenshot({ path: path.join(outputDir, "mobile-workspace-items.png"), fullPage: true });
    const mobileWorkspaceOverflow = await desktop.locator("body").evaluate((body) => body.scrollWidth > window.innerWidth);
    if (mobileWorkspaceOverflow) throw new Error("Workspace item page overflows horizontally on mobile.");
    await desktop.setViewportSize({ width: 1440, height: 960 });

    const itemSearch = desktop.getByRole("textbox", { name: "Search workspace items" });
    const kindSelect = desktop.getByRole("combobox", { name: "Filter workspace item type" });
    if (await itemSearch.count() && await kindSelect.count()) {
      await itemSearch.fill("pdf");
      if (!await desktop.locator(".workspace-report-table tbody tr").count()) throw new Error("Workspace item search returned no PDF rows.");
      await itemSearch.fill("");
      await kindSelect.selectOption("statistical_test");
      if (!await desktop.locator(".workspace-report-table tbody tr").count()) throw new Error("Workspace item kind filter returned no statistical tests.");
      await kindSelect.selectOption("all");
    }

    const openReportButton = desktop.getByRole("button", { name: /^Open / }).first();
    if (await openReportButton.count()) {
      await openReportButton.click();
      const reportHero = desktop.locator(".report-hero");
      try {
        await reportHero.waitFor({ state: "visible", timeout: 30000 });
        await desktop.screenshot({ path: path.join(outputDir, "desktop-report-loaded.png"), fullPage: true });
      } catch {
        console.warn("Saved report did not finish loading within 30 seconds.");
      }
      await navigateAndWait(desktop, workspaceUrl);
    }

    const newItemButton = desktop.locator(".workspace-new-item");
    if (await newItemButton.count()) {
      await newItemButton.click();
      await desktop.screenshot({ path: path.join(outputDir, "desktop-new-item.png"), fullPage: true });
      const closeDialogButton = desktop.getByRole("button", { name: "Close" });
      if (await closeDialogButton.count()) await closeDialogButton.click();
    }

    const dataProfileTab = desktop.locator(".workspace-context-tabs button", { hasText: "Data profile" });
    if (await dataProfileTab.count()) {
      await dataProfileTab.click();
      await desktop.locator("body").waitFor({ state: "visible" });
      const fileInput = desktop.locator(".dropzone input[type=file]").first();
      if (fs.existsSync(sampleFile) && await fileInput.count()) {
        await fileInput.setInputFiles(sampleFile);
        const previewButton = desktop.getByRole("button", { name: "Preview schema" });
        if (await previewButton.count()) {
          await previewButton.click();
          const continueButton = desktop.getByRole("button", { name: "Continue to configuration" });
          try {
            await continueButton.waitFor({ state: "visible", timeout: 30000 });
            await desktop.screenshot({ path: path.join(outputDir, "desktop-dataset-explorer.png"), fullPage: true });
            await continueButton.click();
            await desktop.getByText(/columns$/).first().waitFor({ state: "visible" });
            await desktop.screenshot({ path: path.join(outputDir, "desktop-profiling-config.png"), fullPage: true });
          } catch {
            console.warn("Dataset explorer did not become ready within 30 seconds.");
          }
        }
      }
    }
  }

  const mobile = await createAuthenticatedPage(browser, { width: 390, height: 844 });
  const mobileResults = [];

  for (const view of ["dashboard", "workspaces", "workspace", "reports", "agent", "review", "history", "tests", "settings"]) {
    const query = view === "dashboard" ? "" : `?view=${view}`;
    await navigateAndWait(mobile, `${baseUrl}/${query}`);
    await mobile.screenshot({ path: path.join(outputDir, `mobile-${view}.png`), fullPage: true });
    mobileResults.push(await measurePage(mobile, view));
  }

  console.log(JSON.stringify({ outputDir, desktop: desktopResults, mobile: mobileResults }, null, 2));
} finally {
  await browser.close();
}

async function createAuthenticatedPage(browserInstance, viewport, authSession = session) {
  const page = await browserInstance.newPage({ viewport, deviceScaleFactor: 1 });
  await page.addInitScript((value) => {
    window.localStorage.setItem("profiling-agent.authSession", JSON.stringify(value));
  }, authSession);
  return page;
}

async function navigateAndWait(page, url, readySelector = ".app-shell") {
  const appDataReady = readySelector === ".app-shell"
    ? page.waitForResponse(
      (response) => response.request().method() === "GET" && response.url().includes("/api/v1/workspaces?"),
      { timeout: 5000 },
    ).catch(() => null)
    : Promise.resolve();
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.locator(readySelector).waitFor({ state: "visible", timeout: 30000 });
  await appDataReady;
}

async function measurePage(page, view) {
  return page.locator("body").evaluate((body, activeView) => ({
    view: activeView,
    viewportWidth: window.innerWidth,
    documentWidth: body.scrollWidth,
    documentHeight: body.scrollHeight,
    horizontalOverflow: body.scrollWidth > window.innerWidth,
    kpis: Array.from(document.querySelectorAll(".ui-kpi")).map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        text: element.innerText.replaceAll("\n", " / "),
        left: Math.round(rect.left),
        width: Math.round(rect.width),
        scrollWidth: element.scrollWidth,
      };
    }),
  }), view);
}
