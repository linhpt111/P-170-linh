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
