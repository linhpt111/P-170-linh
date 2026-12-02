/* The profiling flow, driven through the real backend.
 *
 * Everything here goes through the actual API — no mocks — because the value of
 * this suite is proving that the UI, the run configuration and the profiling
 * engine agree with each other. A mock that returns what the UI expects would
 * pass while the product was broken.
 *
 * Run with: npm run test:e2e:flow (needs the backend on PLAYWRIGHT_API_BASE).
 */

import { expect, test } from "@playwright/test";

const CSV = {
  name: "customers.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(
    "customer_id,email,full_name,age,region,balance\n" +
      "1,alice@example.com,Alice Nguyen,34,north,1200.50\n" +
      "2,bob@example.com,Bob Tran,28,south,830.00\n" +
      "3,carol@example.com,Carol Le,45,north,15400.25\n" +
      "4,dave@example.com,Dave Pham,31,south,540.75\n" +
      "5,erin@example.com,Erin Vo,52,north,2210.10\n" +
      "6,frank@example.com,Frank Do,29,east,\n",
  ),
};

async function signIn(page) {
  await page.goto("/");
  await page.getByLabel("Username").fill("da");
  await page.getByLabel("Password").fill("da123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".wb-shell")).toBeVisible();
}

/* With no table selected, the Profile view opens on the Source step, where a
 * file can still be uploaded straight into the flow. */
async function openProfilingFlow(page) {
  await page.getByRole("tab", { name: "Profile", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose a data source" })).toBeVisible({ timeout: 30_000 });
}

async function uploadAndInspect(page) {
  await page.locator('.dropzone input[type="file"]').first().setInputFiles(CSV);
  await expect(page.locator(".file-row", { hasText: "customers.csv" })).toBeVisible();
  await page.getByRole("button", { name: /Inspect .* source/ }).click();
  await expect(page.getByRole("heading", { name: "Select the columns to profile" })).toBeVisible({ timeout: 60_000 });
}

test("selected files stay listed and can be removed individually", async ({ page }) => {
  await signIn(page);
  await openProfilingFlow(page);

  await page.locator('.dropzone input[type="file"]').first().setInputFiles(CSV);
  await expect(page.locator(".file-row")).toHaveCount(1);
  await expect(page.locator(".file-row", { hasText: "customers.csv" })).toBeVisible();

  await page.getByRole("button", { name: "Remove customers.csv" }).click();
  await expect(page.locator(".file-row")).toHaveCount(0);
  await expect(page.getByText("No files selected")).toBeVisible();
});

test("inspection reports schema and flags sensitive columns on the columns step", async ({ page }) => {
  await signIn(page);
  await openProfilingFlow(page);
  await uploadAndInspect(page);

  // Row and column counts come from the real inspection, not a fixture.
  await expect(page.locator(".ui-stat-strip")).toContainText("6 rows");
  await expect(page.locator(".ui-stat-strip")).toContainText("6 columns");
  await expect(page.getByText("6 of 6 columns selected")).toBeVisible();

  const emailRow = page.locator("tr", { hasText: "email" }).first();
  await expect(emailRow.getByText(/Email Address/i)).toBeVisible();

  const nameRow = page.locator("tr", { hasText: "full_name" }).first();
  await expect(nameRow.getByText(/Person Name/i)).toBeVisible();

  // A non-sensitive column must not be flagged.
  const regionRow = page.locator("tr", { hasText: "region" }).first();
  await expect(regionRow.getByText(/Person Name|Email Address/i)).toHaveCount(0);
});

test("columns can be deselected and PII excluded in one action", async ({ page }) => {
  await signIn(page);
  await openProfilingFlow(page);
  await uploadAndInspect(page);

  await expect(page.getByText("6 of 6 columns selected")).toBeVisible();
  await page.getByRole("checkbox", { name: "Profile balance" }).uncheck();
  await expect(page.getByText("5 of 6 columns selected")).toBeVisible();

  await page.getByRole("button", { name: "Exclude PII" }).click();
  await expect(page.getByText("3 of 6 columns selected")).toBeVisible();

  await page.getByRole("button", { name: "Select all" }).click();
  await expect(page.getByText("6 of 6 columns selected")).toBeVisible();
});

test("a statistical test only offers columns it can legally use", async ({ page }) => {
  await signIn(page);
  await openProfilingFlow(page);
  await uploadAndInspect(page);

  await page.getByRole("button", { name: "Continue to checks" }).click();
  await page.getByRole("button", { name: /Hypothesis tests/ }).click();

  await page.getByLabel("Test").selectOption("one-way-anova");
  await page.getByRole("button", { name: "Add test" }).click();

  const groupSelect = page.locator(".configured-test").getByLabel("Group column");
  const groupOptions = await groupSelect.locator("option").allTextContents();
  expect(groupOptions).toContain("region");
  // An identifier and a monetary measure are both wrong as grouping variables.
  expect(groupOptions).not.toContain("email");
  expect(groupOptions).not.toContain("customer_id");
  expect(groupOptions).not.toContain("balance");

  const valueSelect = page.locator(".configured-test").getByLabel("Value column");
  const valueOptions = await valueSelect.locator("option").allTextContents();
  expect(valueOptions).toContain("age");
  expect(valueOptions).not.toContain("region");
});

test("masking behaviour is chosen per column and previewed before running", async ({ page }) => {
  await signIn(page);
  await openProfilingFlow(page);
  await uploadAndInspect(page);

  await page.getByRole("button", { name: "Continue to checks" }).click();
  await page.getByRole("button", { name: /PII & masking/ }).click();

  const emailRow = page.locator(".pii-table tr", { hasText: "email" }).first();
  await emailRow.getByRole("combobox").selectOption("redact");

  await page.getByRole("button", { name: "Preview masked values" }).click();
  await expect(page.getByText("[REDACTED]").first()).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "Show originals" }).click();
  await expect(page.locator(".pii-original").first()).toBeVisible();
});

test("a reviewer can clear a column the detector flagged", async ({ page }) => {
  await signIn(page);
  await openProfilingFlow(page);
  await uploadAndInspect(page);

  await page.getByRole("button", { name: "Continue to checks" }).click();
  await page.getByRole("button", { name: /PII & masking/ }).click();

  const idRow = page.locator(".pii-table tr", { hasText: "customer_id" }).first();
  const sensitiveToggle = idRow.getByRole("checkbox");
  await expect(sensitiveToggle).toBeChecked();
  await sensitiveToggle.uncheck();

  // Clearing a column drops it out of the sensitive set and disables its masking
  // choice: a column that is not sensitive has nothing to hide.
  await expect(idRow.getByRole("combobox")).toBeDisabled();
  await expect(idRow).not.toHaveClass(/is-sensitive/);
  await expect(page.locator(".pii-panel")).toContainText("sensitive /");
});

test("the review step blocks a run with no columns and lists the plan", async ({ page }) => {
  await signIn(page);
  await openProfilingFlow(page);
  await uploadAndInspect(page);

  await page.getByRole("button", { name: "Clear" }).click();
  await page.locator(".workspace-tabs button", { hasText: "Checks" }).click();
  await page.getByRole("button", { name: "Review the plan" }).click();

  await expect(page.getByText("No column selected")).toBeVisible();
  await expect(page.getByRole("button", { name: /Run profiling/ })).toBeDisabled();

  await page.locator(".workspace-tabs button", { hasText: "Columns" }).click();
  await page.getByRole("button", { name: "Select all" }).click();
  await page.getByRole("button", { name: "Continue to checks" }).click();
  await page.getByRole("button", { name: "Review the plan" }).click();
  await expect(page.getByRole("button", { name: /Run profiling/ })).toBeEnabled();
});

test("running the plan produces a report with masked PII and every new section", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page);
  await openProfilingFlow(page);
  await uploadAndInspect(page);

  await page.getByRole("button", { name: "Continue to checks" }).click();

  // A rule the fixture is guaranteed to fail: region contains 'east'.
  await page.getByRole("button", { name: /Quality rules/ }).click();
  await page.getByLabel("Rule").selectOption("accepted_values");
  await page.getByLabel("Column").selectOption("region");
  await page.getByRole("button", { name: "Add rule" }).click();
  await page.locator(".rule-param input").first().fill("north, south");

  await page.getByRole("button", { name: "Review the plan" }).click();
  await page.getByRole("button", { name: /Run profiling/ }).click();

  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible({ timeout: 120_000 });

  // PII section: masked, and the raw values are nowhere on the page.
  await page.getByRole("button", { name: /PII & masking/ }).click();
  await expect(page.getByText("customers.csv").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("alice@example.com");
  await expect(page.locator("body")).not.toContainText("Alice Nguyen");

  await page.getByRole("button", { name: /Validation/ }).click();
  await expect(page.getByText("failed").first()).toBeVisible();

  await page.getByRole("button", { name: /Cleaning/ }).click();
  await expect(page.locator(".cleaning-item").first()).toBeVisible();

  await page.getByRole("button", { name: /Insights/ }).click();
  await expect(page.locator(".insight").first()).toBeVisible();

  await page.getByRole("button", { name: /HITL/ }).click();
  // Masking decisions become review items, so this report must raise at least one.
  await expect(page.locator(".hitl-report-panel")).toBeVisible();
  await expect(page.locator(".hitl-report-table tbody tr").first()).toBeVisible();
});

test("the agent configures the plan from a sentence", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await openProfilingFlow(page);
  await uploadAndInspect(page);

  await page
    .getByPlaceholder("Describe the profiling you want, and the Agent will configure it")
    .fill("only profile age and region");
  await page.getByRole("button", { name: "Configure" }).click();

  await expect(page.locator(".agent-draft")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".agent-draft-changes li").first()).toBeVisible();
});

test("a table imported into the workspace goes straight to the columns step", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);

  // Importing selects the new table; the Profile view then inspects it itself.
  await page.locator('.wb-sidebar input[type="file"]').first().setInputFiles(CSV);
  await expect(page.locator(".wb-grid tbody tr")).toHaveCount(6, { timeout: 60_000 });
  await page.getByRole("tab", { name: "Profile", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Select the columns to profile" })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".ui-stat-strip")).toContainText("6 rows");
});

test("settings is a single global page reached from the sidebar", async ({ page }) => {
  await signIn(page);
  await page.locator(".wb-foot-link", { hasText: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText("Applies to every workspace")).toBeVisible();
});
