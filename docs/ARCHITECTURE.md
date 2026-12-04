# VDAgent — Architecture

## The shape of the product

One screen, no sign-in. The analyst imports tables into one file tree, then works
on the selected table in three views, with an assistant beside them:

```text
sidebar (folders, Remote Sources, Temporary Tables) | Preview · SQL · Notebook | Assistant
```

- **Preview** pages through the rows (sort, search, column stats in the header on
  demand), cleans a column from its header menu, shows two tables side by side, and
  opens the **Inspector**: a health score, per-column statistics and problems, each
  with a `SELECT` that shows the rows behind it.
- **SQL** runs scripts against every table, pages the last result, charts it (bar,
  line, area, pie, scatter; PNG export), offers tips before it runs, saves it as a
  table or a saved query, and keeps a history. With a saved PostgreSQL, MySQL or MariaDB connection it
  can also run read-only queries on that database directly.
- **Notebook** runs Python in the browser (Pyodide); `sql()`, `load_table()` and
  `save_table()` reach the same tables through a message bridge.
- **Assistant** answers questions with SQL it actually ran, and shows the result
  under each query.

## Where the work happens

Everything runs in the browser. The server is an optional bridge for the three
things a browser cannot do on its own.

```text
browser ─────────────────────────────────────────────────────────────────────────
  DuckDB-WASM (worker) ── database file in OPFS (opfs://vdagent.duckdb)
    ├── user tables
    └── __vdagent.docs: folders, datasets, saved queries, notebooks, history
  Pyodide (worker)    ── notebook kernel, talks to DuckDB through the page
  WebLLM (worker)     ── open models on WebGPU, optional
        │  HTTP
        ▼
bridge server (FastAPI) ─────────────────────────────────────────────────────────
  /remote/fetch   fetch a public file the browser cannot (CORS), stream it back
  /connections    saved PostgreSQL/MySQL/MariaDB connections: schema, read-only query, extract
  /ai             relay chat to hosted models (OpenAI, Anthropic, Groq, DeepSeek)
```

No endpoint takes the analyst's tables or files. A local file is registered with
DuckDB-WASM and read in place; a remote file or a database extract comes back as a
file and is imported the same way. The page works without the bridge: only remote
fetching, database sources and hosted models are then unavailable.

The page is served cross-origin isolated (`Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Embedder-Policy: credentialless`), which the MotherDuck client needs;
`credentialless` keeps fonts and the Pyodide CDN loading without extra headers.

## The browser database

DuckDB is the source of truth for which tables exist, because SQL can create and
drop them. Metadata (display name, folder, source) lives in the same database, in
`__vdagent.docs(kind, id, body JSON, updated_at)`, and is reconciled against the
table list on every listing. Operations that change tables (imports, renames,
deletes, save-as-table) run one at a time through a promise-chain lock, so an import
and a reconciliation never interleave.

Two connections share the database: `app` for the app's own reads and writes, and
`user` for SQL the analyst types, so a `BEGIN` left open in the editor cannot
swallow the app's bookkeeping. Writes are followed by a `CHECKPOINT` so a reload
finds them. When OPFS is unavailable (an old browser, or another tab holds the
file) the app falls back to an in-memory database and says so.

The engine (about 34 MB of WebAssembly) starts downloading as soon as the page
loads, alongside the interface, and the sidebar shows its progress ("Starting the
data engine 45%"); an import started before it is ready says it is waiting for it.
DuckDB-WASM drops, without rejecting, every request in flight when its worker
reports an error, which would leave callers — and the lock above — waiting forever.
Every call in `engine/duckdb.js` therefore also races the worker's `error` event:
on one, the calls in flight fail with a message, the worker is terminated so it
releases the OPFS file, and the next call starts a fresh worker on the same file.

## The assistant

The model sees the structure of the tables in context — names, column types, row
counts — and the conversation, never a value from a table. It writes SQL in fenced
blocks (at most three); each block runs only if every statement in it is a read,
and then on the browser's DuckDB, with the result shown under it. A failing query
gets one repair round that sends only the SQL and DuckDB's error. Replies stream.

The assistant stays on topic: the system prompt limits it to the tables, SQL, data
analysis and using VDAgent, with two examples of declining an unrelated message in
one sentence and pointing back to the data. A small model mostly follows this, but
it is an instruction, not a filter.

The prompt also asks the model to:

- State no numbers in its prose, since it writes before any query runs.
- Put any choice it had to make in one "Assumption:" line.
- Ask a question back when no reasonable choice exists.

A prompt does not bind a small model, so two guards do not depend on it:

- An answer stops at 1,024 tokens (`num_predict` for Ollama, `max_tokens` for
  WebLLM and the relay).
- Numbers the text states that neither the question, the schema nor the SQL
  contains are flagged beside the answer (`assistant/numbers.js`).

A numbered heading a model puts inside the SQL block is moved out of the query.

Each query the assistant runs stops after 30 seconds, or when the analyst presses
Stop. It runs as a DuckDB pending query that the page polls, so a cancel request
gets between its steps. A query that ran out of time is not sent for repair.

Downloads are announced before they happen:

- An in-browser model that is not cached yet asks before its first download, with
  its size.
- The notebook says that its first start downloads Python (about 30 MB).
- An Ollama model that has not been pulled gets the `ollama pull` command to run.

`eval/assistant/` measures the assistant's execution accuracy through the app
itself (see its README).

Models:

- **WebLLM** in the browser on WebGPU (default Qwen2.5-Coder 1.5B, about 1.6 GB of
  GPU memory; others up to 7B). No key, nothing leaves the machine.
- **Ollama** on the same machine, called directly at `http://localhost:11434`. Ollama
  answers pages from `localhost` by default; a deployed VDAgent needs
  `OLLAMA_ORIGINS` set to its address.
- **Hosted models** through `/ai/chat`, with the analyst's key or the server's.

## Storage on the server

The bridge keeps only saved database connections (PostgreSQL, MySQL, MariaDB), in
SQLite by default and PostgreSQL in production (`src/storage/`). A password is stored only when
`CONNECTION_SECRET_KEY` is configured and the analyst opts in; it is encrypted
before it is written and never returned to the browser. A source must use a
SELECT-only account: on every new connection the server checks the account's
privileges and refuses one that can write, then sets the session read-only with a
60-second statement timeout. What differs between the three databases (how
privileges are read, how the session is made read-only, how tables are listed and
names quoted) lives in `src/sources/dialects.py`; `tests/integration` checks it
against real servers in Docker.

## Where things live

| Area | Module |
| --- | --- |
| DuckDB-WASM, Arrow → JSON | `frontend/src/engine/duckdb.js` |
| Imports, catalog, SQL, exports | `frontend/src/engine/{ingest,catalog,workspace,sqlScript}.js` |
| Excel read and write | `frontend/src/engine/xlsx.js`, `xlsxWrite.js` |
| Column stats and Inspector | `frontend/src/engine/stats.js` |
| Assistant loop and models | `frontend/src/assistant/{agent,llm}.js`, `webllm.worker.js` |
| Notebook kernel | `frontend/src/notebook/{kernel,pyodide.worker}.js` |
| Workbench shell, preview, SQL, settings UI | `frontend/src/{workbench,preview,sql,settings}/` |
| Translations | `frontend/src/i18n/` |
| Bridge app and routes | `src/main.py`, `src/api/{ai,remote,source}_routes.py` |
| Remote fetching, database sources and their dialects | `src/sources/` |
| Saved connections | `src/storage/` |
