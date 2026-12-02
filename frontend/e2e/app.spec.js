/* Workbench behaviour, against a mocked API.
 *
 * This suite covers what the shell does regardless of the data: signing in,
 * workspaces and folders in the file tree, importing a table, moving between
 * the Preview / SQL / Notebook / Profile views without overflowing the
 * viewport, the assistant, settings, and the report agent. The profiling flow
 * itself runs end to end against the real backend in profiling-flow.spec.js.
 */

import { expect, test } from "@playwright/test";
import { analystSession, authenticate, installMockApi, trackRuntimeErrors } from "./support/mockApi.js";

async function openWorkspace(page, name) {
  await ensureSidebar(page);
  await page.locator(".wb-workspace-switch").click();
  await page.getByRole("menuitem", { name }).click();
  // On a phone the rail closes after a switch; reopen it to read the name.
  await ensureSidebar(page);
  await expect(page.locator(".wb-workspace-name")).toHaveText(name);
  await closeOverlaySidebar(page);
}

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

async function closeOverlaySidebar(page) {
  if ((page.viewportSize()?.width || 1280) >= 860) return;
  const collapse = page.getByRole("button", { name: "Collapse sidebar" });
  if (await collapse.isVisible()) await collapse.click();
}

test("authentication validates credentials, supports roles, and signs out", async ({ page }) => {
  await installMockApi(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");

  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid username or password.")).toBeVisible();

  await page.getByRole("button", { name: /user.*user123/i }).click();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "User workspace is coming soon" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();

  await page.getByLabel("Username").fill(analystSession.username);
  await page.getByLabel("Password").fill("da123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Bring in your data" })).toBeVisible();

  await ensureSidebar(page);
  await page.locator(".wb-user").click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to continue" })).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("workspaces and folders are created from the sidebar", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await ensureSidebar(page);

  await page.locator(".wb-workspace-switch").click();
  await page.getByRole("menuitem", { name: "New workspace" }).click();
  await page.getByLabel("Name").fill("Created by Playwright");
  await page.getByRole("button", { name: "Create" }).click();
  await page.locator(".wb-workspace-switch").click();
  await expect(page.getByRole("menuitem", { name: "Created by Playwright" })).toBeVisible();
  await page.keyboard.press("Escape");

  await openWorkspace(page, "UI Validation");
  await ensureSidebar(page);
  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByLabel("Folder name").fill("QA evidence");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.locator(".wb-tree-row.folder", { hasText: "QA evidence" })).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("a sample imports into the workspace and opens in the preview with the inspector", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await ensureSidebar(page);
  await openWorkspace(page, "UI Validation");

  await importSample(page);
  await ensureSidebar(page);
  await expect(page.locator(".wb-tree-row.item.selected")).toContainText("ui_flow.csv");
  await closeOverlaySidebar(page);
  await expect(page.locator(".wb-grid-head").first()).toContainText("score");
  await expect(page.locator(".wb-head-foot").first()).toContainText("uniq: 4");

  await page.getByRole("button", { name: "Inspector" }).click();
  await expect(page.locator(".wb-health-score")).toContainText("100");
  expect(runtimeErrors).toEqual([]);
});

test("every view is reachable for the selected table and none of them overflow", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await ensureSidebar(page);
  await openWorkspace(page, "UI Validation");
  await importSample(page);

  const views = [
    ["SQL", page.getByText("SQL Editor")],
    ["Notebook", page.getByLabel("Notebook name")],
    ["Profile", page.getByRole("heading", { name: "Select the columns to profile" })],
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
  await authenticate(page);
  await page.goto("/");
  await ensureSidebar(page);
  await openWorkspace(page, "UI Validation");
  await importSample(page);

  await page.getByRole("tab", { name: "SQL", exact: true }).click();
  await page.getByRole("button", { name: /Execute/ }).click();
  await expect(page.locator(".wb-sql-results .wb-result-table tbody tr")).toHaveCount(2);
  await expect(page.locator(".wb-sql-results")).toContainText("2 rows");
});

test("the assistant answers with the SQL it ran, and opens it in the editor", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await ensureSidebar(page);
  await openWorkspace(page, "UI Validation");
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

test("settings is one global page reached from the sidebar", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await ensureSidebar(page);

  await page.locator(".wb-foot-link", { hasText: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText("Applies to every workspace")).toBeVisible();

  await page.getByLabel("Display name").fill("QA Analyst");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved")).toBeVisible();

  await page.getByRole("button", { name: /AI assistant/ }).click();
  await expect(page.getByText("No server key is configured")).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("a saved report opens from the tree and the report agent answers about it", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  await page.goto("/");
  await ensureSidebar(page);
  await openWorkspace(page, "UI Validation");
  await ensureSidebar(page);

  await page.locator(".wb-tree-row.report", { hasText: "ui-flow.csv" }).click();
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();

  const assistant = page.getByRole("complementary", { name: "Assistant" });
  if (!(await assistant.isVisible())) await page.getByRole("button", { name: "Assistant", exact: true }).click();
  await assistant.getByRole("button", { name: "Report", exact: true }).click();
  await assistant.getByPlaceholder("Ask about this report…").fill("Summarize the findings");
  await assistant.getByRole("button", { name: "Send", exact: true }).click();
  await expect(assistant.getByText("Mock agent response")).toBeVisible();
});
