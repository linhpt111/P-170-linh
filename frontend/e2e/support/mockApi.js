/* Test doubles for what the browser app reaches outside itself.
 *
 * The tables live in the browser's DuckDB, so data operations run for real.
 * What is mocked is the server (saved connections, the model proxy, remote
 * file fetching) and the bundled samples, replaced by one tiny CSV so results
 * are predictable. */

const now = "2026-08-27T08:00:00.000Z";

export const sampleCsv = "score,hours,group\n70,2,A\n80,4,A\n85,6,B\n95,8,B\n";

const samples = [
  { id: "ui_flow", name: "Ui Flow", description: "Four scores.", file_name: "ui_flow.csv", path: "ui_flow.csv", size_bytes: sampleCsv.length },
];

export const savedConnection = {
  id: "conn-1",
  user_id: "da_analyst",
  name: "Warehouse",
  connector_id: "postgresql",
  type: "postgresql",
  host: "db.example.com",
  port: 5432,
  database: "analytics",
  username: "reader",
  auth_type: "username_password",
  has_secret: true,
  last_tested_at: now,
  last_test_status: "ok",
  created_at: now,
  updated_at: now,
};

export const assistantReply = '1. Rows by group\n\n```sql\nSELECT "group", count(*) AS n FROM ui_flow GROUP BY ALL ORDER BY 1;\n```\n\nBoth groups appear twice.';

/* Options: connections (saved on the "server"), preferences (written to
 * localStorage before the app starts), tour (leave the welcome tour on),
 * reply (what the mocked model answers: one text, or a list for successive calls). */
export async function installMockApi(page, { connections = [], preferences = null, tour = false, reply = assistantReply } = {}) {
  // `requests` records every call that reaches the server, as "METHOD /path".
  const state = { connections: [...connections], chats: [], requests: [] };

  await page.addInitScript(
    ({ skipTour, stored }) => {
      try {
        if (skipTour) window.localStorage.setItem("vdagent.tour.seen", "1");
        if (stored) window.localStorage.setItem("profiling-agent.preferences", JSON.stringify(stored));
      } catch {
        // Storage may be unavailable; the app copes.
      }
    },
    { skipTour: !tour, stored: preferences },
  );

  await page.route("**/samples/index.json", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(samples) }));
  await page.route("**/samples/ui_flow.csv", (route) => route.fulfill({ status: 200, contentType: "text/csv", body: sampleCsv }));

  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^.*\/api\/v1/, "");
    const method = request.method();
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    state.requests.push(`${method} ${path}`);

    if (method === "GET" && path === "/connections") return json(state.connections);
    // Like the server, a saved connection is only found under the user who saved it.
    const owned = (id) => state.connections.some((item) => item.id === id) && url.searchParams.get("user_id") === "da_analyst";
    const tablesMatch = path.match(/^\/connections\/([^/]+)\/tables$/);
    if (method === "POST" && tablesMatch) {
      if (!owned(tablesMatch[1])) return json({ detail: "Saved connection not found." }, 404);
      return json({ source_type: "postgresql", database: "analytics", tables: [{ schema: "public", table: "scores" }, { schema: "archive", table: "grades" }] });
    }
    const extractMatch = path.match(/^\/connections\/([^/]+)\/extract$/);
    if (method === "POST" && extractMatch) {
      if (!owned(extractMatch[1])) return json({ detail: "Saved connection not found." }, 404);
      return route.fulfill({
        status: 200,
        contentType: "text/csv",
        headers: {
          // Named after the table asked for, as the server does.
          "X-File-Name": `${(({ name, table_name: table }) => name || table || "scores")(JSON.parse(request.postData() || "{}"))}.csv`,
          "X-Source-Label": encodeURIComponent("Warehouse · public.scores"),
          // As a source table larger than the row limit: four rows sampled out of 250,000.
          "X-Source-Meta": encodeURIComponent(JSON.stringify({ connection_id: extractMatch[1], row_limit: 4, total_rows: 250000, sample: "random" })),
          "Access-Control-Expose-Headers": "X-File-Name, X-Source-Label, X-Source-Meta",
        },
        body: sampleCsv,
      });
    }
    if (method === "GET" && path === "/connections/capabilities") return json({ can_store_secrets: true });
    if (method === "DELETE" && path.startsWith("/connections/")) {
      const id = path.split("/")[2];
      state.connections = state.connections.filter((item) => item.id !== id);
      return json({ deleted: true });
    }
    if (method === "GET" && path === "/ai/providers") {
      return json({
        providers: ["openai", "anthropic", "groq", "deepseek", "custom"].map((id) => ({ id, label: id, configured: false, default_model: "", models: [] })),
      });
    }
    if (method === "POST" && path === "/ai/chat") {
      state.chats.push(JSON.parse(request.postData() || "{}"));
      // A list of replies answers each call in turn (the last one repeats).
      const text = Array.isArray(reply) ? reply[Math.min(state.chats.length, reply.length) - 1] : reply;
      const pieces = text.match(/[\s\S]{1,12}/g);
      const body = pieces.map((delta) => `data: ${JSON.stringify({ delta })}\n\n`).join("") + `data: ${JSON.stringify({ done: true })}\n\n`;
      return route.fulfill({ status: 200, contentType: "text/event-stream", body });
    }
    if (method === "POST" && path === "/remote/fetch") {
      return route.fulfill({
        status: 200,
        contentType: "application/octet-stream",
        headers: {
          "X-File-Name": "remote_scores.csv",
          "X-Source-Label": encodeURIComponent("example.com"),
          "X-Source-Meta": encodeURIComponent(JSON.stringify({ host: "example.com" })),
          "Access-Control-Expose-Headers": "X-File-Name, X-Source-Label, X-Source-Meta",
        },
        body: sampleCsv,
      });
    }
    return json({ detail: `Unhandled mock request: ${method} ${path}` }, 404);
  });

  return state;
}

export function trackRuntimeErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    // A refused connection to a server the test does not run is not an app error.
    if (message.type() === "error" && !/Failed to load resource/.test(message.text())) errors.push(`console: ${message.text()}`);
  });
  return errors;
}
