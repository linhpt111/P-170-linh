# Bridge server API

The analyst's tables live in the browser (DuckDB-WASM), so the server has no data
API. It does three things the browser cannot do alone. Every route below is mounted
under `/api/v1`; `GET /health` sits outside the prefix, and `/docs` serves the
interactive OpenAPI page. There is no authentication: run it locally or behind
something that provides it.

## Model relay

```text
GET    /ai/providers     hosted providers, suggested models, and whether the server has a key for each
POST   /ai/chat          { provider: openai|anthropic|groq|deepseek|custom, model?, messages, api_key?, base_url? }
                         -> text/event-stream: data: {"delta": "..."} … data: {"done": true}
```

The browser's own key (`api_key`) is used when given, otherwise the server's.
Without either the call fails with 400 and points to the open models (WebLLM,
Ollama), which need no server at all. The upstream's OpenAI-style stream is
re-emitted as `delta` events; upstream errors come back as a clean message with the
upstream status (401 for a rejected key). `custom` takes a `base_url` and is refused
(403) unless `ALLOW_CUSTOM_LLM_ENDPOINTS` is on, so a shared server cannot be made
to call arbitrary addresses.

## Remote files

```text
POST   /remote/fetch     { provider: url|s3|gcs|huggingface|google_sheets, url | dataset, config?, split?, name? }
                         -> the file, with X-File-Name, X-Source-Label, X-Source-Meta headers
```

Only public files are fetched: every address, and every redirect (at most five),
must resolve to a public IP unless `DATA_ALLOW_PRIVATE_URLS` is set. Downloads are
capped at 300 MB and 60 seconds. `s3://` and `gs://` addresses become their public
HTTPS form. The browser imports the file into its own DuckDB.

## Saved database connections (PostgreSQL, MySQL, MariaDB)

```text
GET    /connections                      ?user_id
GET    /connections/capabilities         whether this deployment can store a password
POST   /connections                      tests the connection (including that it is read-only), then saves it
POST   /connections/{id}/test            ?user_id, body: { password? }
POST   /connections/{id}/tables          ?user_id, body: { password? }
POST   /connections/{id}/schema          ?user_id, body: { password? }  tables and columns, for the SQL schema browser
POST   /connections/{id}/query           ?user_id, body: { sql, limit ≤ 10000, password? }  one read-only query, first rows
POST   /connections/{id}/extract         ?user_id, body: { schema_name, table_name | query, limit ≤ 1000000, name?, password? }
                                         -> CSV stream for the browser to import
DELETE /connections/{id}                 ?user_id
```

Before extracting a table, the server counts its rows. Then:

- If the table fits under `limit`, all of it is sent.
- If it is larger, a random sample of `limit` rows is sent (`ORDER BY random()` on
  PostgreSQL, `ORDER BY RAND()` on MySQL and MariaDB). Otherwise a profile of the
  import would describe whichever rows the server returned first.
- If the count fails (for example, it hits the 60-second limit), the first `limit`
  rows are sent.

`X-Source-Meta` records which case applied, as `total_rows` and `sample` (`null`,
`"random"` or `"first"`). The browser shows it beside the row count and in the
Inspector.

A connection's `type` is `postgresql`, `mysql` or `mariadb`; the port defaults to 5432
or 3306. MySQL and MariaDB sign in with a username and password; `ssl_mode`
(`require`, `verify-ca`, `verify-full`) and `ssl_root_cert_path` turn on TLS.

Sources must use a SELECT-only account. On every new connection the server checks
the account's privileges and refuses one that can write:

- PostgreSQL: `has_database_privilege`, `has_schema_privilege` and
  `has_table_privilege` for CREATE, INSERT, UPDATE, DELETE, TRUNCATE; the session
  is set to `default_transaction_read_only = on` with `statement_timeout`.
- MySQL, MariaDB: `SHOW GRANTS`, including the grants of the account's roles; any
  privilege outside a read-only list (SELECT, SHOW VIEW, USAGE…) refuses the
  account, and so do roles whose grants cannot be read. The session is set to
  `SET SESSION TRANSACTION READ ONLY` with `max_execution_time` (MySQL) or
  `max_statement_time` (MariaDB).

Statements time out after 60 seconds.

A password is stored only when `CONNECTION_SECRET_KEY` is configured *and* the
caller passes `save_password: true`; it is encrypted before it is written and is
never returned to the client. Without the key the endpoint refuses to store it and
the browser asks for it on each use.

## Configuration

| Variable | Purpose |
| --- | --- |
| `CORS_ORIGINS` | Comma-separated allowed browser origins |
| `DATABASE_URL` | SQLite path or PostgreSQL URL for the saved connections |
| `APP_DATA_PATH` | The server's data directory (default `./data`) |
| `CONNECTION_SECRET_KEY` | Encrypts saved source-database passwords. Without it, none are stored |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL` | Server key for OpenAI, used when the browser sends none; optional alternative endpoint |
| `ANTHROPIC_API_KEY`, `GROQ_API_KEY` | Server keys for Anthropic and Groq |
| `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL` | Server key and endpoint for DeepSeek |
| `ALLOW_CUSTOM_LLM_ENDPOINTS` | Let the browser name its own OpenAI-compatible endpoint. Off on shared servers |
| `DATA_ALLOW_PRIVATE_URLS` | Let remote fetching reach private or local hosts. Single-user local installs only |

`CORS_ORIGINS` must list the exact origin the browser runs on. A mismatch shows in
the browser as `Failed to fetch` while `curl` still works, because CORS is a
browser policy.
