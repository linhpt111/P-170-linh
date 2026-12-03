# Backend API

Every route below is mounted under `/api/v1`. `GET /health` sits outside the prefix.
There is no authentication: the workbench is a single local analyst's workspace,
and the browser sends a fixed `user_id` and `workspace_id`.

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

## Folders

```text
GET    /folders                          ?workspace_id (default ws-unclassified); the default folder first
POST   /folders                          { name }  409 when the name is taken (case-insensitive)
PUT    /folders/{id}                     { name }
DELETE /folders/{id}                     its tables, notebooks and saved queries move to the default folder
```

Every workspace has a default folder ("General", shown as Draft in the tree) that
cannot be renamed or deleted.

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

## Configuration

| Variable | Purpose |
| --- | --- |
| `CORS_ORIGINS` | Comma-separated allowed browser origins |
| `DATABASE_URL` | SQLite path or PostgreSQL URL for platform state |
| `APP_DATA_PATH` | Where the workspace DuckDB files and staging directories live |
| `CONNECTION_SECRET_KEY` | Encrypts saved source-database passwords. Without it, none are stored |
| `LLM_PROVIDER`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY` | Server-side model for the assistant (optional; it has a built-in fallback) |
| `DATA_MAX_UPLOAD_MB` | Largest file the data workspace accepts (default 200) |
| `DATA_MEMORY_LIMIT` | DuckDB memory limit per workspace connection (default `1GB`) |
| `DATA_ALLOW_PRIVATE_URLS` | Let remote imports reach private or local hosts. Single-user local installs only |
| `DATA_ALLOW_CUSTOM_LLM_ENDPOINTS` | Let the assistant use a local Ollama server or a custom OpenAI-compatible URL |
| `OLLAMA_BASE_URL` | Where Ollama listens when the above is on (default `http://localhost:11434/v1`) |

`CORS_ORIGINS` must list the exact origin the browser runs on. A mismatch shows in
the browser as `Failed to fetch` while `curl` still works, because CORS is a
browser policy.
