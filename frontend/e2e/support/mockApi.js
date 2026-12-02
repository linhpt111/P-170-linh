const now = "2026-08-27T08:00:00.000Z";

export const analystSession = {
  id: "da_analyst",
  username: "da",
  role: "da",
  displayName: "Data Analyst",
  signedInAt: now,
};

export const sampleProfile = {
  profile_metadata: {
    engine: "duckdb",
    profile_mode: "full",
    sampled: false,
    generated_at: now,
    profiling_version: "0.1.0",
  },
  source: { name: "ui-flow.csv", type: "csv" },
  dataset_summary: { row_count: 4, column_count: 3 },
  columns: [
    {
      name: "score",
      data_type: "DOUBLE",
      null_count: 0,
      distinct_count: 4,
      null_ratio: 0,
      distinct_ratio: 1,
      min: 70,
      max: 95,
      avg: 82.5,
      sample_values: [70, 80, 85, 95],
      top_values: [{ value: 70, count: 1 }],
    },
    {
      name: "hours",
      data_type: "DOUBLE",
      null_count: 0,
      distinct_count: 4,
      null_ratio: 0,
      distinct_ratio: 1,
      min: 2,
      max: 8,
      avg: 5,
      sample_values: [2, 4, 6, 8],
      top_values: [{ value: 2, count: 1 }],
    },
    {
      name: "group",
      data_type: "VARCHAR",
      null_count: 0,
      distinct_count: 2,
      null_ratio: 0,
      distinct_ratio: 0.5,
      sample_values: ["A", "B"],
      top_values: [{ value: "A", count: 2 }, { value: "B", count: 2 }],
    },
  ],
  relationships: {
    correlations: [{ left_column: "score", right_column: "hours", coefficient: 0.95, strength: "strong" }],
    inferred_relationships: [],
  },
  findings: [{ severity: "warning", column: "score", message: "Review the score distribution." }],
  quality_summary: { critical_count: 0, warning_count: 1, info_count: 0 },
  agent_run: { run_id: "run-ui-flow", status: "completed" },
  governance: {},
};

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
    workspace_id: "ws-ui",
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

export async function installMockApi(page) {
  const state = {
    workspaces: [
      {
        id: "ws-unclassified",
        name: "Unclassified",
        description: "Default workspace",
        color: "slate",
        is_default: true,
        report_count: 0,
        source_count: 0,
        warning_count: 0,
        critical_count: 0,
        hitl_pending_count: 0,
        created_at: now,
        updated_at: now,
      },
      {
        id: "ws-ui",
        name: "UI Validation",
        description: "Playwright workspace",
        color: "blue",
        is_default: false,
        report_count: 1,
        source_count: 1,
        warning_count: 1,
        critical_count: 0,
        hitl_pending_count: 0,
        created_at: now,
        updated_at: now,
      },
    ],
    datasets: [],
    folders: [
      {
        id: "folder-general",
        workspace_id: "ws-ui",
        name: "General",
        is_default: true,
        report_count: 1,
        artifact_count: 0,
        created_at: now,
        updated_at: now,
      },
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

    if (method === "GET" && path === "/workspaces") return json(state.workspaces);
    if (method === "POST" && path === "/workspaces") {
      const body = request.postDataJSON();
      const created = {
        id: "ws-created",
        ...body,
        is_default: false,
        report_count: 0,
        source_count: 0,
        warning_count: 0,
        critical_count: 0,
        hitl_pending_count: 0,
        created_at: now,
        updated_at: now,
      };
      state.workspaces.push(created);
      return json(created);
    }
    if (method === "PUT" && /^\/workspaces\/[^/]+$/.test(path)) {
      const workspace = state.workspaces.find((item) => path.endsWith(item.id));
      Object.assign(workspace, request.postDataJSON());
      return json(workspace);
    }
    if (method === "DELETE" && /^\/workspaces\/[^/]+$/.test(path)) {
      const id = path.split("/").at(-1);
      state.workspaces = state.workspaces.filter((item) => item.id !== id);
      return json({ status: "deleted", moved_to: "ws-unclassified" });
    }
    if (method === "GET" && /^\/workspaces\/[^/]+$/.test(path)) {
      const id = path.split("/").at(-1);
      const workspace = state.workspaces.find((item) => item.id === id) || state.workspaces[0];
      return json({
        ...workspace,
        folders: state.folders.map((folder) => ({ ...folder, workspace_id: id })),
        reports: id === "ws-ui" ? [{
          run_id: "run-ui-flow",
          user_id: "da_analyst",
          workspace_id: "ws-ui",
          folder_id: "folder-general",
          source_name: "ui-flow.csv",
          source_type: "csv",
          row_count: 4,
          column_count: 3,
          warning_count: 1,
          critical_count: 0,
          created_at: now,
        }] : [],
        artifacts: [],
      });
    }
    if (method === "GET" && /^\/workspaces\/[^/]+\/folders$/.test(path)) return json(state.folders);
    if (method === "POST" && /^\/workspaces\/[^/]+\/folders$/.test(path)) {
      const folder = {
        id: "folder-created",
        workspace_id: path.split("/")[2],
        name: request.postDataJSON().name,
        is_default: false,
        report_count: 0,
        artifact_count: 0,
        created_at: now,
        updated_at: now,
      };
      state.folders.push(folder);
      return json(folder);
    }
    if (method === "DELETE" && path.startsWith("/folders/")) {
      state.folders = state.folders.filter((folder) => !path.endsWith(folder.id));
      return json({ status: "deleted" });
    }

    if (method === "POST" && path === "/profile/file/schema") return json({
      source_name: "ui-flow.csv",
      source_type: "csv",
      row_count: 4,
      column_count: 3,
      columns: sampleProfile.columns.map(({ name, data_type }) => ({ name, data_type })),
    });
    if (method === "POST" && path === "/profile/file/preview") return json({
      source_name: "ui-flow.csv",
      source_type: "csv",
      rows: [
        { score: 70, hours: 2, group: "A" },
        { score: 80, hours: 4, group: "A" },
        { score: 85, hours: 6, group: "B" },
        { score: 95, hours: 8, group: "B" },
      ],
    });
    if (method === "POST" && path === "/profile/file") return json(sampleProfile);
    if (method === "POST" && path === "/profile/excel") return json({
      collection_type: "excel_workbook",
      collection_name: "ui-flow.xlsx",
      collection_summary: { source_count: 1, total_row_count: 4, total_column_count: 3 },
      sources: [{
        ...sampleProfile,
        source: { name: "ui-flow.xlsx: Sheet1", type: "excel_sheet" },
      }],
      relationships: { correlations: [], inferred_relationships: [] },
    });
    if (method === "POST" && path === "/profile/database/test") return json({
      status: "Connection OK",
      database_type: "sql_server",
      database: "qa",
    });
    if (method === "POST" && path === "/profile/database/tables") return json({
      tables: [
        { schema_name: "dbo", table_name: "Customers" },
        { schema_name: "dbo", table_name: "Orders" },
      ],
    });
    if (method === "POST" && path === "/profile/database/schema") return json({
      source_name: "dbo.Customers",
      source_type: "sql_server",
      row_count: 2,
      column_count: 2,
      columns: [
        { name: "customer_id", data_type: "BIGINT" },
        { name: "customer_name", data_type: "VARCHAR" },
      ],
    });
    if (method === "POST" && path === "/profile/database/preview") return json({
      source_name: "dbo.Customers",
      source_type: "sql_server",
      rows: [
        { customer_id: 1, customer_name: "Ada" },
        { customer_id: 2, customer_name: "Grace" },
      ],
    });
    if (method === "POST" && path === "/profile/database/query/preview") return json({
      source_name: "SQL query",
      source_type: "database_query",
      row_count: 2,
      column_count: 2,
      columns: [
        { name: "customer_id", data_type: "BIGINT" },
        { name: "customer_name", data_type: "VARCHAR" },
      ],
      rows: [
        { customer_id: 1, customer_name: "Ada" },
        { customer_id: 2, customer_name: "Grace" },
      ],
    });
    if (method === "POST" && path === "/analysis/test-eligibility/file") return json({ source_name: "ui_flow.csv", tests: [] });
    if (method === "POST" && path === "/pii/detect/file") return json({
      source_name: "ui_flow.csv",
      source_type: "file",
      columns: [],
      pii_column_count: 0,
    });
    if (method === "POST" && path.startsWith("/analysis/") && path.endsWith("/file")) return json({
      source_name: "ui-flow.csv",
      test_type: path.split("/")[2],
      columns: ["score", "hours"],
      statistic: 0.95,
      p_value: 0.02,
      alpha: 0.05,
      significant: true,
      sample_size: 4,
      groups: {},
      interpretation: "The relationship is statistically significant.",
    });
    if (method === "POST" && /\/artifacts\/statistical-test$/.test(path)) return json({
      id: "artifact-test",
      workspace_id: "ws-ui",
      folder_id: "folder-general",
      user_id: "da_analyst",
      kind: "statistical_test",
      name: "Pearson result",
      source_name: "ui-flow.csv",
      mime_type: "application/json",
      size: 200,
      created_at: now,
    });

    /* Catalogs and connection state the shell loads on every visit to the flow.
     * Without these the profiling screens render their empty fallbacks and the
     * navigation tests below would be asserting the wrong thing. */
    if (method === "GET" && path === "/profiling/catalog") return json({
      metric_groups: [
        { id: "null_analysis", label: "Null analysis", metrics: ["null_count"] },
        { id: "distinct_analysis", label: "Distinct analysis", metrics: ["distinct_count"] },
        { id: "basic_statistics", label: "Basic statistics", metrics: ["min", "max", "avg"] },
        { id: "pii_detection", label: "PII detection", metrics: ["pii_detection"] },
      ],
      rules: [
        { rule_type: "not_null", label: "Not null", scope: "column", description: "No nulls.", params: [], applies_to: "any" },
        { rule_type: "unique", label: "Unique", scope: "column", description: "No duplicates.", params: [], applies_to: "any" },
      ],
      sections: [
        { id: "schema", label: "Schema", description: "Columns and types." },
        { id: "columns", label: "Column metrics", description: "Per-column metrics." },
      ],
      masking_strategies: [
        { id: "none", label: "Leave unchanged", description: "Raw value.", example: "a@b.com" },
        { id: "partial", label: "Partial mask", description: "Hide most of it.", example: "a***@b.com" },
        { id: "redact", label: "Redact", description: "Remove it.", example: "[REDACTED]" },
      ],
      tests: [],
    });
    if (method === "GET" && path === "/connections") return json([]);
    if (method === "GET" && path === "/connections/capabilities") return json({ can_store_secrets: false });

    if (method === "GET" && path === "/profile/reports") return json([]);
    if (method === "GET" && path === "/profile/reports/run-ui-flow") return json({ report: sampleProfile });
    if (method === "GET" && path.endsWith("/comments")) return json([]);
    if (method === "POST" && path.endsWith("/comments")) return json({ id: "comment-1", comment: request.postDataJSON().comment });
    if (method === "GET" && path === "/knowledge/documents") return json([]);
    if (method === "GET" && /^\/users\/[^/]+\/workspace$/.test(path)) return json({
      user_id: "da_analyst",
      display_name: "Data Analyst",
      role: "data_analyst",
    });
    if (method === "PUT" && /^\/users\/[^/]+\/workspace$/.test(path)) return json({
      user_id: "da_analyst",
      ...request.postDataJSON(),
    });
    if (method === "GET" && /^\/users\/[^/]+\/rules$/.test(path)) return json([]);
    if (method === "GET" && path === "/conversations") return json([]);
    if (method === "GET" && /\/conversations\/[^/]+\/messages$/.test(path)) return json([
      { id: "message-agent", role: "agent", content: "Mock agent response" },
    ]);
    if (method === "POST" && path === "/chat") return json({
      conversation_id: "conversation-ui",
      run_id: "chat-run-ui",
      response: "Mock agent response",
    });
    if (method === "GET" && ["/hitl", "/agent/runs"].includes(path)) return json([]);
    if (method === "GET" && /\/agent\/runs\/[^/]+\/trace$/.test(path)) return json([]);
    if (method === "PUT" && path.startsWith("/folders/")) {
      const folder = state.folders.find((item) => path.endsWith(item.id));
      Object.assign(folder, request.postDataJSON());
      return json(folder);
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

export async function authenticate(page) {
  await page.addInitScript((session) => {
    window.localStorage.setItem("profiling-agent.authSession", JSON.stringify(session));
  }, analystSession);
}

export function trackRuntimeErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}
