/* VDAgent in the browser, end to end.
 *
 * Tables live in the browser's DuckDB, so importing, previewing, querying and
 * the Inspector run for real here. The server's parts — saved connections, the
 * model proxy and remote file fetching — are mocked (see support/mockApi.js).
 */

import { expect, test } from "@playwright/test";
import { installMockApi, savedConnection, trackRuntimeErrors } from "./support/mockApi.js";

const HOSTED_MODEL = { version: 4, theme: "dark", accent: "teal", language: "en", ai: { provider: "openai", model: "gpt-4o-mini", apiKey: "test-key" } };

async function importSample(page) {
  await page.getByRole("button", { name: /Ui Flow/ }).click();
  await expect(page.locator(".wb-grid tbody tr")).toHaveCount(4, { timeout: 30_000 });
}

/* Narrow (phone) layouts collapse the sidebar; open it when a test needs it,
 * and close it again where it would cover the canvas. */
async function ensureSidebar(page) {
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

async function openAssistant(page) {
  const assistant = page.getByRole("complementary", { name: "Assistant" });
  if (!(await assistant.isVisible())) await page.getByRole("button", { name: "Assistant", exact: true }).click();
  return assistant;
}

test("the workbench opens straight away, with one file tree and no sign-in", async ({ page }) => {
  await installMockApi(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Get started with VDAgent" })).toBeVisible();
  await expect(page.getByText("Sign in")).toHaveCount(0);
  await ensureSidebar(page);
  await expect(page.locator(".wb-tree-row.folder", { hasText: "General" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveText(["Preview", "SQL", "Notebook"]);
  expect(runtimeErrors).toEqual([]);
});

test.describe("in a Vietnamese browser", () => {
  test.use({ locale: "vi-VN" });

  test("the interface starts in English, and the sidebar switches language and theme", async ({ page }) => {
    await installMockApi(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Get started with VDAgent" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await ensureSidebar(page);
    await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "VI" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "vi");
    await page.getByRole("group", { name: "Giao diện màu" }).getByRole("button", { name: "Sáng" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  });
});

test("the welcome tour opens on the first visit and not after it is closed", async ({ page }) => {
  await installMockApi(page, { tour: true });
  await page.goto("/");

  const tour = page.getByRole("dialog", { name: "Welcome tour" });
  await expect(tour.getByRole("heading", { name: "Welcome to VDAgent" })).toBeVisible();
  await tour.getByRole("button", { name: /Next/ }).click();
  await expect(tour.getByRole("heading", { name: "Bring in any table" })).toBeVisible();
  await tour.getByRole("button", { name: "Close the tour" }).click();
  await expect(tour).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Get started with VDAgent" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Welcome tour" })).toHaveCount(0);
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

test("a sample loads into the browser database, with column stats on demand and the inspector", async ({ page }) => {
  const api = await installMockApi(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");

  await importSample(page);
  await ensureSidebar(page);
  await expect(page.locator(".wb-tree-row.item.selected")).toContainText("ui_flow.csv");
  await closeOverlaySidebar(page);
  await expect(page.locator(".wb-grid-head").first()).toContainText("score");
  await expect(page.locator(".wb-head-foot")).toHaveCount(0);
  await page.getByRole("button", { name: "Show stats" }).click();
  await expect(page.locator(".wb-head-foot").first()).toContainText("uniq: 4");
  await page.getByRole("button", { name: "Hide stats" }).click();
  await expect(page.locator(".wb-head-foot")).toHaveCount(0);

  await page.getByRole("button", { name: "Inspector", exact: true }).click();
  await expect(page.locator(".wb-health-score")).toContainText("100");

  // Importing, previewing and inspecting never sent anything to the server:
  // the only calls are the reads the workbench makes at start-up.
  expect(api.requests.every((request) => request.startsWith("GET "))).toBe(true);
  expect(api.requests.some((request) => /\/data|\/upload/.test(request))).toBe(false);

  // The table is kept in the browser: it is still there after a reload.
  await page.reload();
  await ensureSidebar(page);
  await expect(page.locator(".wb-tree-row.item", { hasText: "ui_flow.csv" })).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("column actions in the grid header rename and delete columns", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await importSample(page);

  await page.locator(".wb-grid-head", { hasText: "group" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Rename column/ }).click();
  await page.getByLabel("New name").fill("team");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(page.locator(".wb-grid-head", { hasText: "team" })).toBeVisible();

  await page.locator(".wb-grid-head", { hasText: "hours" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete column" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(".wb-grid-head", { hasText: "hours" })).toHaveCount(0);
  await expect(page.locator(".wb-grid tbody tr")).toHaveCount(4);
});

test("a remote file is fetched through the server and opens as a table", async ({ page }) => {
  await installMockApi(page);
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");

  await page.getByRole("button", { name: /Remote Sources/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import data" });
  await dialog.getByPlaceholder("https://example.com/data.csv").fill("https://example.com/remote_scores.csv");
  await dialog.locator('button[type="submit"]').click();
  await expect(page.locator(".wb-grid tbody tr")).toHaveCount(4, { timeout: 30_000 });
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

test("the notebook opens with its side panels closed and one toolbar row to open them", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await importSample(page);

  await page.getByRole("tab", { name: "Notebook", exact: true }).click();
  const tools = page.getByRole("toolbar", { name: "Notebook tools" });
  await expect(tools).toBeVisible();
  await expect(page.locator(".wb-nb-panel")).toHaveCount(0);

  await tools.getByRole("button", { name: "Templates" }).click();
  await expect(page.locator(".wb-nb-panel")).toContainText("First look at a table");
  await tools.getByRole("button", { name: "Templates" }).click();
  await expect(page.locator(".wb-nb-panel")).toHaveCount(0);
});

test("a second tab says its tables are not saved while another tab holds the database", async ({ page, context }) => {
  await installMockApi(page);
  await page.goto("/");
  await page.locator(".wb-sidebar").waitFor();
  await expect(page.getByText(/Not saved in this tab/)).toHaveCount(0);

  const second = await context.newPage();
  await installMockApi(second);
  await second.goto("/");
  await ensureSidebar(second);
  await expect(second.getByText(/Not saved in this tab/)).toBeVisible({ timeout: 20_000 });
  await second.close();
});

test("the SQL view runs queries in the browser, charts them and offers tips", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await importSample(page);

  await page.getByRole("tab", { name: "SQL", exact: true }).click();
  await page.getByRole("button", { name: /Execute/ }).click();
  await expect(page.locator(".wb-sql-results .wb-result-table tbody tr")).toHaveCount(4);
  await expect(page.locator(".wb-sql-results")).toContainText("4 rows");

  await page.getByRole("button", { name: "Chart", exact: true }).click();
  await page.getByRole("button", { name: "pie", exact: true }).click();
  await expect(page.locator(".wb-chart .recharts-pie")).toBeVisible();

  await page.getByRole("button", { name: /Tips/ }).click();
  await expect(page.locator(".wb-sql-tips")).toBeVisible();
});

test("split view shows a second table beside the first", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await importSample(page);
  await ensureSidebar(page);
  await page.getByRole("button", { name: "Import from cloud or database" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import data" });
  await dialog.getByRole("button", { name: /Sample datasets/ }).click();
  await dialog.getByRole("button", { name: "Import", exact: true }).first().click();
  await expect(dialog).toHaveCount(0);
  await closeOverlaySidebar(page);

  await page.getByRole("button", { name: "Split view" }).click();
  const second = page.getByLabel("Second table");
  await expect(second.locator(".wb-grid tbody tr")).toHaveCount(4, { timeout: 30_000 });
  await second.getByRole("button", { name: "Close split view" }).click();
  await expect(page.getByLabel("Second table")).toHaveCount(0);
});

test("the assistant streams its answer, runs the SQL here and sends no rows", async ({ page }) => {
  const api = await installMockApi(page, { preferences: HOSTED_MODEL });
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await importSample(page);

  const assistant = await openAssistant(page);
  await assistant.getByRole("button", { name: /Quick stats/ }).click();
  await expect(assistant.locator(".wb-qcard")).toBeVisible({ timeout: 20_000 });
  await expect(assistant.getByText("Both groups appear twice.")).toBeVisible();
  await expect(assistant.locator(".wb-qcard")).toContainText("2 rows");

  const sent = JSON.stringify(api.chats[0].messages);
  expect(sent).toContain("ui_flow");
  expect(sent).toContain("(4 rows)");
  expect(sent).not.toContain("85");
  // The model is told to stay on the data rather than chat about anything.
  expect(sent).toContain("Decline only a message that has nothing to do with these");

  await assistant.getByRole("button", { name: "View full" }).first().click();
  await expect(page.getByText("SQL Editor")).toBeVisible();
  expect(runtimeErrors).toEqual([]);
});

test("keyboard shortcuts search the table, run SQL and open the assistant", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "a phone has no keyboard shortcuts");
  await installMockApi(page);
  await page.goto("/");
  await importSample(page);

  await page.keyboard.press("Control+f");
  const search = page.getByPlaceholder(/Search all columns of/);
  await expect(search).toBeFocused();
  await search.fill("B");
  await expect(page.locator(".wb-grid tbody tr")).toHaveCount(2);

  await page.getByRole("tab", { name: "SQL", exact: true }).click();
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".wb-sql-results")).toContainText("4 rows");

  const assistant = page.getByRole("complementary", { name: "Assistant" });
  const wasOpen = await assistant.isVisible();
  await page.keyboard.press("Control+k");
  await expect(assistant).toHaveCount(wasOpen ? 0 : 1);
  await page.keyboard.press("Control+k");
  await expect(assistant).toHaveCount(wasOpen ? 1 : 0);
});

test("a failing query gets one repair round that carries the structure and the error, never a value", async ({ page }) => {
  // Casting "group" fails on its first value, and DuckDB's error quotes that value ('A').
  const api = await installMockApi(page, {
    preferences: HOSTED_MODEL,
    reply: [
      '1. Average score\n\n```sql\nSELECT avg(score) AS mean FROM ui_flow WHERE CAST("group" AS INTEGER) >= 0;\n```',
      "```sql\nSELECT avg(score) AS mean FROM ui_flow;\n```",
    ],
  });
  await page.goto("/");
  await importSample(page);

  const assistant = await openAssistant(page);
  await assistant.getByRole("button", { name: /Quick stats/ }).click();
  const card = assistant.locator(".wb-qcard");
  await expect(card).toContainText("82.5", { timeout: 20_000 });
  await expect(card).toContainText("Fixed");

  expect(api.chats).toHaveLength(2);
  const repairRound = api.chats[1].messages.map((message) => message.content).join("\n");
  expect(repairRound).toContain('CAST("group" AS INTEGER)');
  expect(repairRound).toContain('"ui_flow" (4 rows): "score" BIGINT, "hours" BIGINT, "group" VARCHAR');
  expect(repairRound).toContain("Could not convert string '…'");
  expect(repairRound).not.toContain("'A'");
  for (const value of ["70", "80", "85", "95"]) expect(repairRound).not.toContain(value);
});

test("a heading inside the SQL block is moved out, and numbers no query produced are flagged", async ({ page }) => {
  await installMockApi(page, {
    preferences: HOSTED_MODEL,
    reply: [
      "```sql\n1. Average score\nSELECT avg(score) AS mean FROM ui_flow;\n```",
      "The highest score is 98.5 and the lowest is 72.3.",
    ],
  });
  await page.goto("/");
  await importSample(page);

  const assistant = await openAssistant(page);
  await assistant.getByRole("button", { name: /Quick stats/ }).click();
  await expect(assistant.locator(".wb-qcard").first()).toContainText("82.5", { timeout: 20_000 });
  await expect(assistant.getByRole("note")).toHaveCount(0);

  await assistant.getByRole("textbox", { name: "Message" }).fill("What are the highest and lowest scores?");
  await assistant.getByRole("button", { name: "Send" }).click();
  await expect(assistant.getByRole("note")).toContainText("No query ran for this answer, so its numbers (98.5, 72.3)", { timeout: 20_000 });
});

test("Stop halts a heavy query the assistant is running, and the engine keeps working", async ({ page }) => {
  await installMockApi(page, { preferences: HOSTED_MODEL, reply: "1. Count a very large range\n\n```sql\nSELECT count(*) FROM range(50000000000);\n```" });
  await page.goto("/");
  await importSample(page);

  const assistant = await openAssistant(page);
  await assistant.getByRole("button", { name: /Quick stats/ }).click();
  await expect(assistant.locator(".wb-qcard")).toBeVisible({ timeout: 20_000 });
  await assistant.getByRole("button", { name: "Stop" }).click();
  await expect(assistant.getByText("Stopped.")).toBeVisible({ timeout: 15_000 });

  // The engine is free again: the table still pages.
  await assistant.getByRole("button", { name: "Close assistant" }).click();
  await expect(page.locator(".wb-grid tbody tr")).toHaveCount(4);
});

test("an in-browser model asks before its first download", async ({ page }) => {
  // The default model runs in the browser; a stand-in WebGPU lets the check reach the cache question.
  await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: { requestAdapter: async () => null }, configurable: true }));
  await installMockApi(page);
  const downloads = [];
  // Model weights and their compiled library come from these hosts; the web-llm library itself is local.
  page.on("request", (request) => { if (/huggingface\.co|binary-mlc-llm-libs|raw\.githubusercontent\.com/.test(request.url())) downloads.push(request.url()); });
  await page.goto("/");
  await importSample(page);

  const assistant = await openAssistant(page);
  await assistant.getByRole("button", { name: /Quick stats/ }).click();
  const consent = assistant.getByRole("group", { name: "Download the model?" });
  await expect(consent).toContainText("Qwen2.5 Coder 1.5B");
  await expect(consent).toContainText("1.1 GB");
  expect(downloads).toEqual([]);

  // Agreeing goes on with the question; here the stand-in GPU has no adapter, which is reported.
  await consent.getByRole("button", { name: "Download and answer" }).click();
  await expect(assistant.getByText(/no WebGPU/)).toBeVisible({ timeout: 20_000 });
});

test("the assistant refuses to run SQL that would change the data", async ({ page }) => {
  await installMockApi(page, { preferences: HOSTED_MODEL, reply: "1. Remove the table\n\n```sql\nDROP TABLE ui_flow;\n```" });
  await page.goto("/");
  await importSample(page);

  const assistant = await openAssistant(page);
  await assistant.getByRole("button", { name: /Quick stats/ }).click();
  await expect(assistant.locator(".wb-qcard")).toContainText("Only read-only queries run automatically", { timeout: 20_000 });

  await assistant.getByRole("button", { name: "Close assistant" }).click();
  await ensureSidebar(page);
  await expect(page.locator(".wb-tree-row.item", { hasText: "ui_flow.csv" })).toBeVisible();
});

test("settings covers the models, connections and the Vietnamese interface", async ({ page }) => {
  await installMockApi(page, { connections: [savedConnection] });
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");
  await ensureSidebar(page);

  await page.locator(".wb-foot-link", { hasText: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByLabel("Provider").selectOption("openai");
  await expect(page.getByText("No server key is configured for")).toBeVisible();

  await page.getByRole("button", { name: /Connections/ }).click();
  await expect(page.getByText("db.example.com:5432/analytics")).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No saved connections")).toBeVisible();

  await page.getByRole("button", { name: /Appearance/ }).click();
  await page.getByRole("combobox", { name: "Language" }).selectOption("vi");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.getByRole("heading", { name: "Cài đặt" })).toBeVisible();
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

test("a table is imported from a saved connection under Remote Sources", async ({ page }) => {
  await installMockApi(page, { connections: [savedConnection] });
  await page.goto("/");
  await ensureSidebar(page);

  await page.locator(".wb-tree-row.folder", { hasText: "Remote Sources" }).click();
  await page.locator(".wb-tree-row.item", { hasText: "Warehouse" }).click();
  const dialog = page.getByRole("dialog", { name: "Import data" });
  await expect(dialog.getByRole("combobox", { name: "Connection" })).toContainText("Warehouse — PostgreSQL");
  await dialog.getByRole("button", { name: /Browse tables/ }).click();
  await dialog.getByRole("option", { name: /public\.\s*scores/ }).click();
  await dialog.locator(".wb-import-actions").getByRole("button", { name: /^Import/ }).click();
  await expect(page.locator(".wb-grid tbody tr")).toHaveCount(4, { timeout: 30_000 });
  // The source table was larger than the limit: the rows are a random sample, and the profile says so.
  await expect(page.locator(".wb-sample-tag")).toHaveText("random sample of 250,000");
  await closeOverlaySidebar(page);
  await page.getByRole("button", { name: "Inspector", exact: true }).click();
  await expect(page.getByRole("note")).toContainText("A random sample of 4 of the 250,000 rows");
});

test("a new connection takes the default port of the database type", async ({ page }) => {
  await installMockApi(page);
  await page.goto("/");
  await ensureSidebar(page);
  await page.getByRole("button", { name: "Import from cloud or database" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import data" });
  await dialog.getByRole("button", { name: /^Database/ }).click();

  const type = dialog.getByRole("combobox", { name: "Database type" });
  const port = dialog.getByLabel("Port", { exact: true });
  await expect(port).toHaveValue("5432");
  await type.selectOption({ label: "MySQL" });
  await expect(port).toHaveValue("3306");
  await type.selectOption({ label: "MariaDB" });
  await expect(port).toHaveValue("3306");
  await port.fill("6033");
  await type.selectOption({ label: "PostgreSQL" });
  await expect(port).toHaveValue("6033");
});
