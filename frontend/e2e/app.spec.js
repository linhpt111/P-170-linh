/* Workbench behaviour, against a mocked API.
 *
 * This suite covers what the shell does regardless of the data: opening
 * straight into the workbench (there is no sign-in), folders in the file tree,
 * importing a table, moving between the Preview / SQL / Notebook views without
 * overflowing the viewport, the assistant, settings and saved connections.
 */

import { expect, test } from "@playwright/test";
import { installMockApi, savedConnection, trackRuntimeErrors } from "./support/mockApi.js";

async function importSample(page) {
  await page.getByRole("button", { name: /Ui Flow/ }).click();
  await expect(page.locator(".wb-grid tbody tr")).toHaveCount(4);
}

/* Narrow (phone) layouts collapse the sidebar; open it when a test needs it,
 * and close it again where it would cover the canvas. */
async function ensureSidebar(page) {
  // isVisible() does not wait, so wait for the shell to render first.
  await page.locator(".wb-sidebar").waitFor();
  const expand = page.getByRole("button", { name: "Expand sidebar" });
  if (await expand.isVisible()) await expand.click();
}

/* Row actions show on hover with a mouse, always on a touch screen. */
async function openRowMenu(row, name) {
  await row.hover();
  await row.getByRole("button", { name }).click();
}

async function closeOverlaySidebar(page) {
  if ((page.viewportSize()?.width || 1280) >= 860) return;
  const collapse = page.getByRole("button", { name: "Collapse sidebar" });
  if (await collapse.isVisible()) await collapse.click();
}

test("the workbench opens straight away, with one file tree and no sign-in", async ({ page }) => {
  await installMockApi(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Get started with VDAgent" })).toBeVisible();
  await expect(page.getByText("Sign in")).toHaveCount(0);
  await ensureSidebar(page);
  await expect(page.locator(".wb-tree-row.folder", { hasText: "General" })).toBeVisible();
  await expect(page.locator(".wb-workspace-switch")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review center" })).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveText(["Preview", "SQL", "Notebook"]);
  expect(runtimeErrors).toEqual([]);
});

test("folders are created, renamed and deleted from the sidebar", async ({ page }) => {
  await installMockApi(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await ensureSidebar(page);

  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByLabel("Folder name").fill("QA evidence");
  await page.getByRole("button", { name: "Create" }).click();
  const folder = page.locator(".wb-tree-row.folder", { hasText: "QA evidence" });
  await expect(folder).toBeVisible();

  await openRowMenu(folder, "QA evidence actions");
  await page.getByRole("menuitem", { name: "Rename folder" }).click();
  await page.getByLabel("Folder name").fill("Evidence");
  await page.getByRole("button", { name: "Rename" }).click();
  const renamed = page.locator(".wb-tree-row.folder", { hasText: "Evidence" });
  await expect(renamed).toBeVisible();

  await openRowMenu(renamed, "Evidence actions");
  await page.getByRole("menuitem", { name: "Delete folder" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(renamed).toHaveCount(0);
  expect(runtimeErrors).toEqual([]);
});

test("a sample imports into the workspace and opens in the preview with the inspector", async ({ page }) => {
  await installMockApi(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");

  await importSample(page);
  await ensureSidebar(page);
  await expect(page.locator(".wb-tree-row.item.selected")).toContainText("ui_flow.csv");
  await closeOverlaySidebar(page);
  await expect(page.locator(".wb-grid-head").first()).toContainText("score");
  // Column stats stay out of the headers until asked for.
  await expect(page.locator(".wb-head-foot")).toHaveCount(0);
  await page.getByRole("button", { name: "Show stats" }).click();
  await expect(page.locator(".wb-head-foot").first()).toContainText("uniq: 4");
  await page.getByRole("button", { name: "Hide stats" }).click();
  await expect(page.locator(".wb-head-foot")).toHaveCount(0);

  await page.getByRole("button", { name: "Inspector", exact: true }).click();
  await expect(page.locator(".wb-health-score")).toContainText("100");
  expect(runtimeErrors).toEqual([]);
});

test("every view is reachable for the selected table and none of them overflow", async ({ page }) => {
  await installMockApi(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await importSample(page);

  const views = [
    ["SQL", page.getByText("SQL Editor")],
    ["Notebook", page.getByLabel("Notebook name")],
    ["Preview", page.locator(".wb-grid")],
  ];
  for (const [mode, marker] of views) {
    await page.getByRole("tab", { name: mode, exact: true }).click();
    await expect(marker).toBeVisible({ timeout: 20_000 });
    const overflow = await page.locator("body").evaluate((body) => body.scrollWidth > window.innerWidth);
    expect(overflow, `${mode} view overflows horizontally`).toBe(false);
  }
  expect(runtimeErrors).toEqual([]);
});

test("the SQL view runs a query and shows its result", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await importSample(page);

  await page.getByRole("tab", { name: "SQL", exact: true }).click();
  await page.getByRole("button", { name: /Execute/ }).click();
  await expect(page.locator(".wb-sql-results .wb-result-table tbody tr")).toHaveCount(2);
  await expect(page.locator(".wb-sql-results")).toContainText("2 rows");
});

test("the assistant answers with the SQL it ran, and opens it in the editor", async ({ page }) => {
  await installMockApi(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await importSample(page);

  const assistant = page.getByRole("complementary", { name: "Assistant" });
  if (!(await assistant.isVisible())) await page.getByRole("button", { name: "Assistant", exact: true }).click();
  await assistant.getByRole("button", { name: /Quick stats/ }).click();
  await expect(assistant.locator(".wb-qcard")).toBeVisible();
  await expect(assistant.getByText("Both groups have 2 rows.")).toBeVisible();

  await assistant.getByRole("button", { name: "View full" }).first().click();
  await expect(page.getByText("SQL Editor")).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("settings covers the assistant, appearance and saved connections", async ({ page }) => {
  await installMockApi(page, { connections: [savedConnection] });
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await ensureSidebar(page);

  await page.locator(".wb-foot-link", { hasText: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText("No server key is configured")).toBeVisible();

  await page.getByRole("button", { name: /Appearance/ }).click();
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.getByRole("button", { name: /Connections/ }).click();
  await expect(page.getByText("db.example.com:5432/analytics")).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No saved connections")).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("a saved connection under Remote Sources can be removed from its menu", async ({ page }) => {
  await installMockApi(page, { connections: [savedConnection] });
  await page.goto("/");
  await ensureSidebar(page);

  await page.locator(".wb-tree-row.folder", { hasText: "Remote Sources" }).click();
  const row = page.locator(".wb-tree-row.item", { hasText: "Warehouse" });
  await expect(row).toBeVisible();
  await openRowMenu(row, "Warehouse actions");
  await page.getByRole("menuitem", { name: "Remove connection" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
});
