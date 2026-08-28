/* Shell-level behaviour, against a mocked API.
 *
 * This suite covers what the shell does regardless of the data: signing in,
 * managing workspaces and folders, moving between workspace views, and not
 * overflowing the viewport. The profiling flow itself is covered end to end
 * against the real backend in profiling-flow.spec.js — mocking it here would
 * only assert that the fixtures match the fixtures.
 */

import { expect, test } from "@playwright/test";
import { analystSession, authenticate, installMockApi, trackRuntimeErrors } from "./support/mockApi.js";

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
  await expect(page.getByRole("heading", { name: "Overview Dashboard" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to continue" })).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("workspaces and folders can be created from the workspaces screen", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/?view=workspaces");
  await expect(page.getByRole("heading", { name: "Workspaces" })).toBeVisible();

  await page.getByRole("button", { name: "New workspace", exact: true }).click();
  await page.getByLabel("Name").fill("Created by Playwright");
  await page.getByLabel("Description").fill("End-to-end validation");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByText("Created by Playwright", { exact: true })).toBeVisible();

  await page.locator(".workspace-card", { hasText: "UI Validation" }).getByRole("button", { name: /Open workspace/ }).click();
  await page.locator(".workspace-context-tabs").getByRole("button", { name: "Folders", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Workspace items" })).toBeVisible();

  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByLabel("Folder name").fill("QA evidence");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.locator(".workspace-folder-row", { hasText: "QA evidence" })).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("every workspace view is reachable and none of them overflow", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/?view=overview&workspace=ws-ui");

  const views = [
    ["Overview", "UI Validation"],
    ["Profiling", "Choose a data source"],
    ["Reports", "Reports"],
    ["Folders", "Workspace items"],
    ["Runs", "History"],
    ["Agent", "Ask, investigate, and configure"],
    ["Review", "Review center"],
    ["Statistical tests", "Statistical tests"],
  ];

  for (const [tab, heading] of views) {
    await page.locator(".workspace-context-tabs").getByRole("button", { name: tab, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();

    const overflow = await page.locator("body").evaluate((body) => body.scrollWidth > window.innerWidth);
    expect(overflow, `${tab} view overflows horizontally`).toBe(false);
  }
  expect(runtimeErrors).toEqual([]);
});

test("the new item dialog opens the profiling flow", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  await page.goto("/?view=overview&workspace=ws-ui");

  await page.locator(".workspace-new-item").click();
  await expect(page.getByRole("heading", { name: "New item" })).toBeVisible();
  await page.getByRole("dialog", { name: "New item" }).getByRole("button", { name: /Data profile/ }).click();
  await expect(page.getByRole("heading", { name: "Choose a data source" })).toBeVisible();
});

test("settings is global and reached from the shell rail, not the workspace", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/?view=overview&workspace=ws-ui");

  await expect(page.locator(".workspace-context-tabs").getByText("Settings")).toHaveCount(0);

  await page.locator(".sidebar-global-nav").getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText("Applies to every workspace")).toBeVisible();

  await page.getByRole("button", { name: "Profile", exact: true }).click();
  await page.getByLabel("Display name").fill("QA Analyst");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Profile saved")).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("the agent answers from the workspace agent view", async ({ page }) => {
  await installMockApi(page);
  await authenticate(page);
  await page.goto("/?view=agent&workspace=ws-ui");
  await expect(page.getByRole("heading", { name: "Ask, investigate, and configure" })).toBeVisible();

  await page.getByPlaceholder(/Ask about this report/).fill("Summarize the test result");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Mock agent response")).toBeVisible();
});
