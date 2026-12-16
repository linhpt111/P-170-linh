/* VDAgent in the browser, end to end.
 *
 * Tables live in the browser's DuckDB, so importing, previewing, querying and
 * the Inspector run for real here. The server's parts — saved connections, the
 * model proxy and remote file fetching — are mocked (see support/mockApi.js).
 *
 * Tiếng Việt: các ca này thao tác trên giao diện thật như người dùng. Bảng nằm trong DuckDB của trình duyệt
 * nên nhập, xem, truy vấn đều chạy thật; máy chủ cầu nối và mô hình ngôn ngữ được giả lập (support/mockApi.js).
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

// Mở app là vào thẳng bàn làm việc: không có đăng nhập, có thư mục "General" và ba tab Preview / SQL / Notebook.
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

  // Trình duyệt tiếng Việt vẫn mở giao diện tiếng Anh, nền tối; đổi sang tiếng Việt và nền sáng ở thanh bên,
  // tải lại trang vẫn giữ lựa chọn.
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

// Lần đầu mở app thì hiện hướng dẫn làm quen; đã đóng thì tải lại trang không hiện nữa.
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

// Tạo, đổi tên và xoá thư mục từ thanh bên.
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

// Nạp bảng mẫu vào DuckDB trong trình duyệt; bật/tắt thống kê cột; Inspector cho 100 điểm. Không có dữ liệu
// nào gửi lên máy chủ, và bảng vẫn còn sau khi tải lại trang.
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

// Bấm chuột phải vào tiêu đề cột để đổi tên cột và xoá cột; số dòng không đổi.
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

// Nhập file từ địa chỉ web (đi qua máy chủ cầu nối giả lập) và mở ra thành bảng.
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

// Chuyển qua đủ ba chế độ xem SQL, Notebook, Preview; không chế độ nào bị tràn ngang màn hình.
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

// Notebook mở ra với các bảng phụ đóng sẵn; nút "Templates" trên thanh công cụ mở và đóng bảng mẫu.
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

// Mở app ở tab thứ hai khi tab đầu đang giữ CSDL: tab thứ hai báo "Not saved in this tab".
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

// Tab SQL: bấm Execute chạy truy vấn ngay trong trình duyệt (ra 4 dòng), vẽ biểu đồ tròn, mở gợi ý tối ưu.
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

// Nạp thêm bảng thứ hai, chia đôi màn hình để xem hai bảng cạnh nhau, rồi đóng lại.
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

// Trợ lý trả lời dần từng đoạn, chạy SQL ngay trong trình duyệt và hiện kết quả. Thứ gửi cho mô hình chỉ có
// tên bảng, số dòng và cấu trúc, không có giá trị nào trong bảng (vd: 85).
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

// Phím tắt: Ctrl+F tìm trong bảng, Ctrl+Enter chạy SQL, Ctrl+K bật/tắt trợ lý. Chỉ chạy trên máy tính.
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

// Câu SQL đầu của trợ lý bị lỗi: app gửi đúng một lượt sửa, kèm câu SQL, cấu trúc bảng và lỗi đã che giá trị
// ('A' thành '…'); câu sửa chạy ra 82.5 và được đánh dấu "Fixed".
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

// Mô hình để nhầm tiêu đề "1. Average score" trong khối SQL: app tách ra và vẫn chạy được. Câu trả lời
// có con số không do truy vấn nào tạo ra (98.5, 72.3): app gắn cảnh báo.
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

// Câu hỏi không liên quan đến dữ liệu (tiếng Việt và tiếng Anh) bị từ chối ngay, không gửi cho mô hình;
// câu hỏi về dữ liệu vẫn được gửi bình thường.
test("a message that is not about the data is declined without asking the model", async ({ page }) => {
  const api = await installMockApi(page, { preferences: HOSTED_MODEL });
  await page.goto("/");
  await importSample(page);

  const assistant = await openAssistant(page);
  const message = assistant.getByRole("textbox", { name: "Message" });
  await message.fill("tôi có vấn đề với người yêu");
  await assistant.getByRole("button", { name: "Send" }).click();
  await expect(assistant.getByText(/Mình chỉ hỗ trợ phân tích dữ liệu trong VDAgent/)).toBeVisible();
  await message.fill("What is the capital of France?");
  await assistant.getByRole("button", { name: "Send" }).click();
  await expect(assistant.getByText(/I only help with the data in VDAgent/)).toBeVisible();
  expect(api.chats).toHaveLength(0);

  // A question about the data still goes to the model.
  await message.fill("What are the highest and lowest scores?");
  await assistant.getByRole("button", { name: "Send" }).click();
  await expect(assistant.locator(".wb-qcard").first()).toBeVisible({ timeout: 20_000 });
  expect(api.chats).toHaveLength(1);
});

// Mô hình nhận kèm các câu hỏi trước nếu chúng cùng nói về những bảng đó; đổi ngữ cảnh sang có thêm bảng
// khác thì các câu cũ không được gửi kèm.
test("the model gets the earlier turns about the same tables only", async ({ page }) => {
  const api = await installMockApi(page, { preferences: HOSTED_MODEL });
  await page.goto("/");
  await importSample(page);
  await ensureSidebar(page);
  await page.getByRole("button", { name: "Import from cloud or database" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import data" });
  await dialog.getByRole("button", { name: /Sample datasets/ }).click();
  await dialog.getByRole("button", { name: "Import", exact: true }).first().click();
  await expect(dialog).toHaveCount(0);
  await closeOverlaySidebar(page);

  const assistant = await openAssistant(page);
  const message = assistant.getByRole("textbox", { name: "Message" });
  const ask = async (text, count) => {
    await message.fill(text);
    await assistant.getByRole("button", { name: "Send" }).click();
    await expect.poll(() => api.chats.length, { timeout: 20_000 }).toBe(count);
    await expect(assistant.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });
  };
  const asked = (chat) => chat.messages.filter((item) => item.role === "user").map((item) => item.content);

  await ask("What is the average score?", 1);
  await ask("And the highest score?", 2);
  expect(asked(api.chats[1])).toEqual(["What is the average score?", "And the highest score?"]);

  // Another table joins the context: the turns about the open table alone stay out.
  await assistant.locator(".wb-context-pill").click();
  await page.getByRole("menuitem").filter({ hasNotText: "open table" }).first().click();
  await ask("How many rows does each table have?", 3);
  expect(asked(api.chats[2])).toEqual(["How many rows does each table have?"]);
});

// Chọn mô hình Anthropic chưa có khoá: app hỏi khoá API (ô nhập ẩn, có nút hiện). Khoá được mã hoá khi lưu,
// localStorage chỉ giữ 4 ký tự cuối; khoá vẫn gửi kèm câu hỏi, kể cả sau khi tải lại trang.
test("a hosted model without a key asks for one, keeps it encrypted and sends it with the questions", async ({ page }) => {
  const api = await installMockApi(page);
  await page.goto("/");
  await importSample(page);
  const secret = "sk-ant-test-0123456789wxyz";
  const stored = () => page.evaluate(() => JSON.stringify({ ...window.localStorage }));

  const assistant = await openAssistant(page);
  await assistant.locator(".wb-model-pill").click();
  await page.getByRole("menuitem", { name: /Anthropic.*needs key/ }).click();
  const dialog = page.getByRole("dialog", { name: "API key · Anthropic" });
  const field = dialog.getByLabel("API key", { exact: true });
  await expect(field).toHaveAttribute("type", "password");
  await field.fill(secret);
  await dialog.getByRole("button", { name: "Show the key" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await dialog.getByRole("button", { name: "Save key" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(assistant.locator(".wb-model-pill")).toContainText("claude");

  // Nothing in the browser's storage shows the key; only its last four characters.
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem("vdagent.ai-keys") || "")).toContain('"hint":"wxyz"');
  expect(await stored()).not.toContain(secret);
  expect(await stored()).not.toContain("0123456789");

  const ask = async (count) => {
    await assistant.getByRole("textbox", { name: "Message" }).fill("What is the average score?");
    await assistant.getByRole("button", { name: "Send" }).click();
    await expect.poll(() => api.chats.length, { timeout: 20_000 }).toBe(count);
  };
  await ask(1);
  expect(api.chats[0].provider).toBe("anthropic");
  expect(api.chats[0].api_key).toBe(secret);

  // After a reload the key is read back from its encrypted copy.
  await page.reload();
  await expect(page.locator(".wb-grid tbody tr")).toHaveCount(4, { timeout: 30_000 });
  await openAssistant(page);
  await ask(2);
  expect(api.chats[1].api_key).toBe(secret);
  expect(await stored()).not.toContain(secret);
});

// Địa chỉ API gõ thiếu "https://" (hoặc đang gõ dở) trỏ vào chính trang giao diện, nơi trả về HTML: app vẫn mở được.
test("an API address without a scheme does not take the app down", async ({ page }) => {
  await installMockApi(page, { preferences: { version: 4, language: "en", apiBase: "vdagent-api.onrender.com" } });
  const runtimeErrors = trackRuntimeErrors(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Get started with VDAgent" })).toBeVisible();
  // Ba nơi liệt kê kết nối đã lưu: ô "Run on" của tab SQL, mục Remote Sources, trang Settings.
  // Thanh bên mở sau cùng: trên điện thoại nó che phần chính.
  await importSample(page);
  await page.getByRole("tab", { name: "SQL", exact: true }).click();
  await ensureSidebar(page);
  await page.locator(".wb-tree-row.folder", { hasText: "Remote Sources" }).click();
  await page.locator(".wb-foot-link", { hasText: "Settings" }).click();
  await page.getByRole("button", { name: /Connections/ }).click();
  await expect(page.getByText("0 saved")).toBeVisible();
  await expect(page.getByText("Frontend render error")).toHaveCount(0);
  expect(runtimeErrors).toEqual([]);
});

// Khoá API mà bản cũ lưu dạng chữ thường được chuyển sang kho mã hoá, và vẫn dùng được để hỏi.
test("a key saved as plain text by an older version moves to the encrypted store", async ({ page }) => {
  const api = await installMockApi(page, { preferences: HOSTED_MODEL });
  await page.goto("/");
  await importSample(page);
  const preferences = () => page.evaluate(() => window.localStorage.getItem("profiling-agent.preferences") || "");
  await expect.poll(preferences).not.toContain("test-key");

  const assistant = await openAssistant(page);
  await assistant.getByRole("textbox", { name: "Message" }).fill("What is the average score?");
  await assistant.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => api.chats.length, { timeout: 20_000 }).toBe(1);
  expect(api.chats[0].api_key).toBe("test-key");
});

// Trợ lý chạy một truy vấn rất nặng; bấm Stop thì truy vấn dừng ("Stopped.") và bảng vẫn xem được bình thường.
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

// Mô hình chạy trong trình duyệt (WebLLM) hỏi trước khi tải lần đầu (Qwen2.5 Coder 1.5B, 1,1 GB); chưa đồng ý
// thì không tải gì. Máy không có WebGPU thì báo lỗi rõ ràng.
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

// Trợ lý không tự chạy câu SQL làm thay đổi dữ liệu (DROP TABLE); bảng vẫn còn nguyên.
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

// Trang Settings: chọn nhà cung cấp mô hình (báo máy chủ chưa có khoá), xoá kết nối đã lưu, đổi giao diện
// sang tiếng Việt.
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

// Xoá một kết nối đã lưu ngay từ menu của nó trong mục "Remote Sources".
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

// Nhập một bảng từ kết nối đã lưu (PostgreSQL giả lập). Bảng nguồn lớn hơn giới hạn nên chỉ lấy mẫu ngẫu nhiên,
// và cả bảng lẫn Inspector đều ghi rõ đây là mẫu của 250.000 dòng.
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

// Tick chọn nhiều bảng (bỏ tick, "Select all") rồi nhập 2 bảng cùng lúc; mỗi schema vào một thư mục riêng,
// bảng ngoài schema mặc định mang thêm tên schema (archive_grades).
test("several tables are ticked and imported from a database at once", async ({ page }) => {
  await installMockApi(page, { connections: [savedConnection] });
  await page.goto("/");
  await ensureSidebar(page);

  await page.locator(".wb-tree-row.folder", { hasText: "Remote Sources" }).click();
  await page.locator(".wb-tree-row.item", { hasText: "Warehouse" }).click();
  const dialog = page.getByRole("dialog", { name: "Import data" });
  await dialog.getByRole("button", { name: /Browse tables/ }).click();
  const ticked = dialog.getByRole("listbox", { name: "Tables" }).getByRole("option", { selected: true });
  await dialog.getByRole("option", { name: /public\.\s*scores/ }).click();
  await dialog.getByRole("option", { name: /archive\.\s*grades/ }).click();
  await expect(ticked).toHaveCount(2);
  // One click on a ticked table unticks it; "Select all" ticks every table shown.
  await dialog.getByRole("option", { name: /archive\.\s*grades/ }).click();
  await expect(ticked).toHaveCount(1);
  await dialog.getByRole("button", { name: "Select all" }).click();
  await expect(ticked).toHaveCount(2);
  await expect(dialog.getByText("Each table keeps its name")).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: /a folder of its own/ })).toBeChecked();

  await dialog.locator(".wb-import-actions").getByRole("button", { name: /^Import 2 tables/ }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  await ensureSidebar(page);
  // Each schema has its folder; a table outside the default schema carries the schema's name.
  await expect(page.locator(".wb-tree-row.folder", { hasText: "Warehouse · public" })).toBeVisible();
  await expect(page.locator(".wb-tree-row.folder", { hasText: "Warehouse · archive" })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /^scores\b/ })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: /^archive_grades\b/ })).toBeVisible();
});

// Tạo kết nối mới: đổi loại CSDL thì cổng mặc định đổi theo (5432, 3306); cổng đã tự gõ thì được giữ nguyên.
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
