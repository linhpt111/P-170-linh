const now = "2026-08-27T08:00:00.000Z";

const sampleColumns = [
  { name: "score", type: "DOUBLE", kind: "numeric" },
  { name: "hours", type: "DOUBLE", kind: "numeric" },
  { name: "group", type: "VARCHAR", kind: "text" },
];

export const sampleDataset = {
  sample: { id: "ui_flow", name: "Ui Flow", description: "Four scores.", file_name: "ui_flow.csv", size_bytes: 64 },
  dataset: {
    id: "ds-ui-flow",
    user_id: "da_analyst",
    workspace_id: "ws-unclassified",
    folder_id: null,
    name: "ui_flow.csv",
    table_name: "ui_flow",
    source_type: "sample",
    source_label: "Sample · Ui Flow",
    source_meta: {},
    row_count: 4,
    column_count: 3,
    size_bytes: 64,
    columns: sampleColumns,
    created_at: now,
    updated_at: now,
  },
  rows: [
    [70, 2, "A"],
    [80, 4, "A"],
    [85, 6, "B"],
    [95, 8, "B"],
  ],
  csv: "score,hours,group\n70,2,A\n80,4,A\n85,6,B\n95,8,B\n",
  stats: [
    { name: "score", type: "DOUBLE", kind: "numeric", unique_count: 4, null_count: 0, mean: 82.5, histogram: [{ start: 70, end: 82.5, count: 2 }, { start: 82.5, end: 95, count: 2 }], top_values: [] },
    { name: "hours", type: "DOUBLE", kind: "numeric", unique_count: 4, null_count: 0, mean: 5, histogram: [{ start: 2, end: 5, count: 2 }, { start: 5, end: 8, count: 2 }], top_values: [] },
    { name: "group", type: "VARCHAR", kind: "text", unique_count: 2, null_count: 0, mean: null, histogram: [], top_values: [{ value: "A", count: 2, percentage: 50 }, { value: "B", count: 2, percentage: 50 }] },
  ],
  inspection: {
    dataset_id: "ds-ui-flow",
    table_name: "ui_flow",
    row_count: 4,
    column_count: 3,
    size_bytes: 64,
    missing_cells: 0,
    duplicate_rows: 0,
    health: { score: 100, completeness: 100, uniqueness: 100, consistency: 100 },
    type_counts: { numeric: 2, text: 1 },
    columns: [],
    problems: [],
  },
  queryResult: {
    columns: [{ name: "group", type: "VARCHAR", kind: "text" }, { name: "n", type: "BIGINT", kind: "numeric" }],
    rows: [["A", 2], ["B", 2]],
    total_rows: 2,
    offset: 0,
    limit: 500,
    elapsed_ms: 3,
    statement_type: "SELECT",
    statements_executed: 1,
    message: null,
    tables_changed: false,
  },
};

export const savedConnection = {
  id: "conn-ui",
  user_id: "da_analyst",
  name: "Warehouse",
  connector_id: "postgresql",
  type: "postgresql",
  host: "db.example.com",
  port: 5432,
  database: "analytics",
  username: "reader",
  auth_type: "username_password",
  has_secret: false,
  last_test_status: "ok",
  created_at: now,
  updated_at: now,
};

export async function installMockApi(page, { connections = [] } = {}) {
  const state = {
    datasets: [],
    connections: [...connections],
    folders: [
      { id: "fld-ws-unclassified", workspace_id: "ws-unclassified", name: "General", is_default: true, created_at: now, updated_at: now },
    ],
  };

  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    const json = (value, status = 200) => route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(value),
    });

    /* Folders of the tree. */
    if (method === "GET" && path === "/folders") return json(state.folders);
    if (method === "POST" && path === "/folders") {
      const name = request.postDataJSON().name;
      if (state.folders.some((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
        return json({ detail: `A folder named "${name}" already exists.` }, 409);
      }
      const folder = { id: `fld-${state.folders.length}`, workspace_id: "ws-unclassified", name, is_default: false, created_at: now, updated_at: now };
      state.folders.push(folder);
      return json(folder);
    }
    if (method === "PUT" && path.startsWith("/folders/")) {
      const folder = state.folders.find((item) => path.endsWith(item.id));
      Object.assign(folder, request.postDataJSON());
      return json(folder);
    }
    if (method === "DELETE" && path.startsWith("/folders/")) {
      state.folders = state.folders.filter((folder) => !path.endsWith(folder.id));
      return json({ deleted: true });
    }

    /* Saved database connections (Remote Sources). */
    if (method === "GET" && path === "/connections") return json(state.connections);
    if (method === "GET" && path === "/connections/capabilities") return json({ can_store_secrets: false });
    if (method === "DELETE" && path.startsWith("/connections/")) {
      state.connections = state.connections.filter((item) => !path.endsWith(item.id));
      return json({ deleted: true });
    }

    /* The data workspace: one sample table the views can browse. */
    if (method === "GET" && path === "/data/tree") {
      const workspaceId = url.searchParams.get("workspace_id");
      return json({
        datasets: state.datasets.filter((item) => item.workspace_id === workspaceId),
        saved_queries: [],
        notebooks: [],
      });
    }
    if (method === "GET" && path === "/data/samples") return json([sampleDataset.sample]);
    if (method === "POST" && path === "/data/import/sample") {
      const body = request.postDataJSON();
      const created = { ...sampleDataset.dataset, workspace_id: body.workspace_id };
      state.datasets.push(created);
      return json(created);
    }
    if (method === "GET" && /^\/data\/datasets\/[^/]+\/rows$/.test(path)) return json({
      dataset_id: sampleDataset.dataset.id,
      columns: sampleDataset.dataset.columns,
      rows: sampleDataset.rows,
      total_rows: sampleDataset.rows.length,
      offset: 0,
      limit: Number(url.searchParams.get("limit") || 1000),
    });
    if (method === "GET" && /^\/data\/datasets\/[^/]+\/column-stats$/.test(path)) return json(sampleDataset.stats);
    if (method === "GET" && /^\/data\/datasets\/[^/]+\/inspect$/.test(path)) return json(sampleDataset.inspection);
    if (method === "GET" && /^\/data\/datasets\/[^/]+\/export$/.test(path)) {
      return route.fulfill({ status: 200, contentType: "text/csv", body: sampleDataset.csv });
    }
    if (method === "POST" && path === "/data/query") return json(sampleDataset.queryResult);
    if (method === "GET" && path === "/data/query/history") return json([]);
    if (method === "GET" && path === "/data/assistant/status") return json({
      configured: false,
      provider: "openai",
      model: "gpt-4o-mini",
      providers: [],
    });
    if (method === "POST" && path === "/data/assistant") return json({
      reply: "1. Rows by group\n\n```sql\nSELECT \"group\", count(*) AS n FROM ui_flow GROUP BY ALL;\n```",
      summary: "Both groups have 2 rows.",
      queries: [{ sql: "SELECT \"group\", count(*) AS n FROM ui_flow GROUP BY ALL;", primary: true, result: sampleDataset.queryResult }],
      mode: "builtin",
      provider: "builtin",
      model: "rules",
      notice: null,
    });

    return json({ detail: `Unhandled mock request: ${method} ${path}` }, 404);
  });

  return state;
}

export function trackRuntimeErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}
