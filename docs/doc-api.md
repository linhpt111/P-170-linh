# Backend API

Every route below is mounted under `/api/v1`. `GET /health` sits outside the prefix.

The API is additive against the previous build: every route that existed before is
still here with the same contract. The new ones sit alongside them.

## The unified profiling run

Upload and database profiling take the same `ProfilingRunConfig` and produce the
same `ProfileResult`. These two endpoints are the intended entry point.

```text
POST /profile/run/files        multipart: files[], config, targets, user_id, workspace_id
POST /profile/run/database     json: DatabaseRunRequest
```

`config` is a JSON `ProfilingRunConfig`:

```json
{
  "columns": ["customer_id", "email", "region"],
  "metrics": ["null_analysis", "distinct_analysis", "basic_statistics", "pii_detection"],
  "sections": ["schema", "columns", "findings", "validations", "pii"],
  "rules": [
    { "id": "r1", "rule_type": "not_null", "column": "email", "severity": "critical" },
    { "id": "r2", "rule_type": "accepted_values", "column": "region", "params": { "values": ["north", "south"] } }
  ],
  "tests": [
    { "test_type": "one_way_anova", "value_column": "age", "group_column": "region", "alpha": 0.05 }
  ],
  "pii_policies": [
    { "column": "email", "is_pii": true, "pii_type": "email", "masking": "redact", "decided_by": "user" }
  ],
  "pii_detection_enabled": true,
  "pii_masking_enabled": true,
  "options": {
    "sampling_enabled": false,
    "sample_size": 10000,
    "null_warning_threshold": 0.1,
    "outlier_method": "iqr",
    "correlation_enabled": true,
    "top_values_limit": 5,
    "pattern_detection": true
  }
}
```

`targets` scopes a config to one source, which is how per-file column selection is
sent. Each entry is a `ProfilingScopeTarget` — `kind` (`file`, `excel_sheet`,
`table`, `query`), `name`, optional `schema_name`/`table_name`/`query`, and its own
`config`. A target without a config inherits the run-level one.

`DatabaseRunRequest` carries either an inline `connection` or a saved
`connection_id` (plus `password` when the secret was not stored), the `targets`,
and the shared `config`.

Both return a `ProfileCollectionResult` whose `sources` are full `ProfileResult`
objects, each already saved as a report.

## What a report contains

`ProfileResult` keeps every field it had, and adds:

| Field | Meaning |
| --- | --- |
| `pii_summary` | Detected columns, masked columns, columns left raw, and the policy behind each |
| `validations` / `validation_summary` | Per-rule outcome and the pass/fail/skip counts |
| `hypothesis_tests` | Statistical tests run with the profile |
| `cleaning_recommendations` | Suggested fixes. Never applied; `applied` is always false |
| `agent_insights` | Plain-language reading of the numbers |
| `hitl_summary` | Pending/approved/rejected review counts |
| `run_config` | The configuration this run executed |

## PII detection and masking

```text
GET  /pii/strategies                masking behaviours and the default per PII category
POST /pii/detect/file               multipart: file -> PiiDetectionResult
POST /pii/detect/database           json: connection + table -> PiiDetectionResult
POST /pii/preview                   json: policies + rows -> masked rows and samples
```

Masking strategies: `none`, `partial`, `full`, `redact`, `hash`, `tokenize`.
`hash` and `tokenize` are deterministic, so equal values stay equal and can still
be joined on without exposing the value.

Detection returns a `recommended_masking` per column; a reviewer may change both
the classification and the masking. `is_pii: false` is an explicit clearance and
keeps the column readable.

Masking applies to what is *shown* — report previews, exports, traces, HITL
evidence and agent answers. Source data is never rewritten.

## Configuration catalogs

```text
GET  /profiling/catalog             metric groups, rule types, sections, masking strategies, tests
GET  /profiling/rules/suggest       ?run_id&user_id -> starter rules derived from a previous run
```

The UI builds its pickers from `/profiling/catalog` rather than holding a second
copy of these definitions.

## Statistical test eligibility

```text
POST /analysis/test-eligibility/file        multipart: file
POST /analysis/test-eligibility/database    json: connection + table
POST /analysis/test-eligibility/columns     json: columns + distinct_counts
```

Each test reports, per role, the columns that satisfy it. A numeric-only role
never lists a category, a grouping role never lists a per-row identifier or a
continuous measure, and a test with no eligible column comes back
`runnable: false` with the reason.

## Saved database connections

```text
GET    /connections                      ?user_id
GET    /connections/capabilities         whether this deployment can store a password
POST   /connections                      tests the connection, then saves it
POST   /connections/{id}/test            ?user_id, body: { password? }
POST   /connections/{id}/tables          ?user_id, body: { password? }
DELETE /connections/{id}                 ?user_id
```

A password is stored only when `CONNECTION_SECRET_KEY` is configured *and* the
caller passes `save_password: true`; it is encrypted before it is written and is
never returned to the client. Without the key the endpoint refuses to store it and
the connection is saved without a secret.

## Agent-authored configuration

```text
POST /agent/profiling-config             json: ProfilingConfigRequest -> ProfilingConfigDraft
POST /agent/profiling-config/from-file   multipart: file + instruction (columns read from the CSV)
```

Returns a draft configuration plus what changed and what the agent still needs to
know. The draft is sanitised against the real schema: a column that does not exist
is dropped, and a test is kept only if every role names an eligible column. When
no model is reachable, a deterministic keyword path produces the same shape.

## Data workspace

Tables an analyst imports, browses, queries and asks about. Each user workspace
has its own DuckDB file under `APP_DATA_PATH/datawork/`; the routes below read and
write it.

```text
GET    /data/tree                         ?user_id&workspace_id -> tables, saved queries, notebooks
GET    /data/datasets                     ?user_id&workspace_id (reconciled with the DuckDB file)
GET    /data/datasets/{id}                ?user_id
PATCH  /data/datasets/{id}                { user_id, name?, folder_id? }  renaming renames the table
DELETE /data/datasets/{id}                ?user_id  drops the table
POST   /data/import/files                 multipart: files (CSV, TSV, JSON, NDJSON, Parquet, XLSX; .gz too)
POST   /data/import/remote                { provider: url|s3|gcs|huggingface|google_sheets, url | dataset, config?, split?, name? }
POST   /data/import/database              { connection_id, password?, schema_name, table_name | query, limit, name? }
GET    /data/samples                      bundled sample datasets
POST   /data/import/sample                { sample_id }
GET    /data/datasets/{id}/rows           ?offset&limit&sort&direction&search  one page, server-side
GET    /data/datasets/{id}/column-stats   distinct, missing, mean and a histogram or top values per column
GET    /data/datasets/{id}/inspect        health score, per-column statistics, problems with fix SQL
GET    /data/datasets/{id}/export         ?format=csv|json|parquet|xlsx&limit
POST   /data/query                        { sql, offset, limit, source }  scripts run in order; the last result is paged
POST   /data/query/save-table             { sql, name }  one SELECT becomes a new table
POST   /data/query/export                 { sql, format }  full result of one read-only query
GET    /data/query/history                ?user_id&workspace_id ; DELETE clears it
GET    /data/saved-queries ; POST ; PUT /{id} ; DELETE /{id}
GET    /data/notebooks/{id} ; POST /data/notebooks ; PUT /{id} ; DELETE /{id}
GET    /data/assistant/status             which model providers are configured and allowed
POST   /data/assistant                    { message, history, dataset_ids, active_dataset_id, explain_results, llm }
```

**SQL is sandboxed.** Each workspace connection runs with DuckDB external access
off: SQL cannot read or write files, reach the network, `ATTACH` another database,
install extensions or change settings. The only path it can touch is that
workspace's own staging directory, where imports and exports are parked briefly.
Statements are interrupted after two minutes.

**Remote imports fetch public files only.** Every address, and every redirect, must
resolve to a public IP; private and local hosts are refused unless
`DATA_ALLOW_PRIVATE_URLS` is set. Downloads are capped at 300 MB.

**The assistant answers with SQL it ran.** It sees each table's schema and a few
example values, never whole tables. Its SQL is executed read-only (anything but
`SELECT`/`WITH`/`SUMMARIZE`/`DESCRIBE`/`PIVOT` is refused), a failing query is sent
back once for a correction, and a second call turns the results into a short
answer. Without a model key it falls back to built-in analyses (overview, missing
values, duplicates, top values, statistics, correlations) so it still answers.
Notebooks run Python in the browser (Pyodide) and reach tables only through
`/data/query` and `/data/datasets/{id}/export`.

## Existing routes

Unchanged from the previous build.

### Agent and conversations

```text
POST /chat
POST /conversations
GET  /conversations
GET  /conversations/{conversation_id}/messages
GET  /status
GET  /agent/tools
GET  /agent/runs
GET  /agent/runs/{run_id}
GET  /agent/runs/{run_id}/trace
GET  /agent/traces
```

### Human review

```text
GET  /hitl
POST /hitl/{record_id}/approve
POST /hitl/{record_id}/reject
```

A PII classification raises a `pii_masking_policy` checkpoint. Approving keeps the
classification and its masking; rejecting clears the column.

### File profiling

```text
POST /profile/file
POST /profile/file/schema
POST /profile/file/preview
POST /profile/file/columns
POST /profile/file/correlations
POST /profile/file/findings
POST /profile/file/sections
POST /profile/files
POST /profile/excel
```

### Database profiling

```text
POST /profile/database/test
POST /profile/database/tables
POST /profile/database/schema
POST /profile/database/preview
POST /profile/database/query/preview
POST /profile/database/table
POST /profile/database/query
POST /profile/database/sections
```

### Statistical tests

```text
POST /analysis/statistical-test/file
POST /analysis/pearson-correlation/file
POST /analysis/spearman-correlation/file
POST /analysis/independent-t-test/file
POST /analysis/chi-square-independence/file
POST /analysis/one-way-anova/file
POST /analysis/statistical-tests/file
POST /analysis/statistical-test/database
```

### Workspaces, folders, reports and artifacts

```text
GET    /workspaces
POST   /workspaces
GET    /workspaces/{workspace_id}
PUT    /workspaces/{workspace_id}
DELETE /workspaces/{workspace_id}
GET    /workspaces/{workspace_id}/folders
POST   /workspaces/{workspace_id}/folders
PUT    /folders/{folder_id}
DELETE /folders/{folder_id}
GET    /workspaces/{workspace_id}/artifacts
POST   /workspaces/{workspace_id}/artifacts/statistical-test
GET    /artifacts/{artifact_id}
GET    /artifacts/{artifact_id}/download
DELETE /artifacts/{artifact_id}
GET    /profile/reports
GET    /profile/reports/{run_id}
GET    /profile/reports/{run_id}/comments
POST   /profile/reports/{run_id}/comments
PUT    /profile/reports/{run_id}/folder
PUT    /profile/reports/{run_id}/workspace
POST   /profile/reports/{run_id}/pdf
```

The PDF export carries the PII, validation, hypothesis test, cleaning and insight
sections, and inherits the report's masking.

### Identity, documents and plans

```text
GET  /users/{user_id}/workspace
PUT  /users/{user_id}/workspace
GET  /users/{user_id}/rules
POST /users/{user_id}/rules
POST /knowledge/documents
GET  /knowledge/documents
GET  /knowledge/search
POST /profiling/plans
POST /profiling/plans/{plan_id}/confirm
POST /profiling/database-plan
```

## Configuration

| Variable | Purpose |
| --- | --- |
| `CORS_ORIGINS` | Comma-separated allowed browser origins |
| `DATABASE_URL` | SQLite path or PostgreSQL URL for platform state |
| `CONNECTION_SECRET_KEY` | Encrypts saved source-database passwords. Without it, none are stored |
| `LLM_PROVIDER`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY` | Model access for the agent |
| `DATA_MAX_UPLOAD_MB` | Largest file the data workspace accepts (default 200) |
| `DATA_MEMORY_LIMIT` | DuckDB memory limit per workspace connection (default `1GB`) |
| `DATA_ALLOW_PRIVATE_URLS` | Let remote imports reach private or local hosts. Single-user local installs only |
| `DATA_ALLOW_CUSTOM_LLM_ENDPOINTS` | Let the assistant use a local Ollama server or a custom OpenAI-compatible URL |
| `OLLAMA_BASE_URL` | Where Ollama listens when the above is on (default `http://localhost:11434/v1`) |

`CORS_ORIGINS` must list the exact origin the browser runs on. A mismatch shows in
the browser as `Failed to fetch` while `curl` still works, because CORS is a
browser policy.
