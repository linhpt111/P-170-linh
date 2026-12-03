# Data Workbench — Architecture

## The shape of the product

One screen, no sign-in. A single local analyst imports tables into one file tree,
then works on the selected table in three views, with an assistant beside them:

```text
sidebar (folders, Remote Sources, Temporary Tables) | Preview · SQL · Notebook | Assistant
```

- **Preview** pages through the rows server-side (sort, search, column stats in the
  header) and opens the **Inspector**: a health score, per-column statistics and
  problems with the SQL that fixes them.
- **SQL** runs scripts against every table, pages the last result, charts it, saves
  it as a table or a saved query, and keeps a history.
- **Notebook** runs Python in the browser (Pyodide); `sql()`, `load_table()` and
  `save_table()` reach the workspace through the API.
- **Assistant** answers questions with SQL it actually ran, and shows the result
  under each query.

The browser keeps a fixed user id (`da_analyst`) and the default workspace
(`ws-unclassified`); the API still takes both, so the storage layout does not
assume a single user.

## The data workspace

Everything an analyst imports becomes a table in the **workspace's DuckDB file**
(`APP_DATA_PATH/datawork/<user>/<workspace>/workspace.duckdb`), so every view and
the assistant read the same rows.

```text
import (file · folder · URL · S3 · GCS · HuggingFace · Google Sheets · database · sample)
        │
        ▼
 workspace DuckDB ──► Preview (paged rows, column stats, Inspector)
                  ──► SQL (scripts, paged results, save as table, history)
                  ──► Notebook (Pyodide in the browser, via /data/query and export)
                  ──► Assistant (schema → SQL → run read-only → answer)
```

DuckDB is the source of truth for which tables exist, because SQL can create and
drop them; the metadata (name, folder, source) is reconciled against it on every
listing. Each workspace has one connection, guarded by a lock, and that connection
is sandboxed before use: external access off except for the workspace's staging
directory, configuration locked, statements interrupted after two minutes.

Remote imports fetch public files only: every address and redirect must resolve
to a public IP unless `DATA_ALLOW_PRIVATE_URLS` is set. Database imports copy a
table or a read-only query from a saved PostgreSQL or SQL Server connection; the
source connection is opened read-only.

## The assistant

The assistant never invents a number. It is given the schema and a few example
values, writes SQL, and the app runs that SQL read-only and shows the result under
it; a failed query is sent back once with its error, and a second call turns the
results into a short answer. Models are reached through LangChain's OpenAI-compatible
client (OpenAI, DeepSeek, and — when `DATA_ALLOW_CUSTOM_LLM_ENDPOINTS` is on — Ollama
or a custom URL). With no model configured a built-in planner answers the common
questions (overview, missing values, duplicates, top values, statistics,
correlations) with fixed SQL, and explains a failed query from its error.

## Storage

Platform state is SQLite by default and PostgreSQL in production, behind one
repository split into mixins (`src/storage/`): folders, saved database connections,
and the workspace records (tables, saved queries, query history, notebooks). The
rows of imported tables are not there; they live in the DuckDB files.

A saved connection stores its password only when `CONNECTION_SECRET_KEY` is
configured and the analyst opts in; the value is encrypted before it is written and
never returned to the browser. Without the key the platform refuses to store it and
asks on each use — failing closed is the right default for a credential.

## Where things live

| Area | Module |
| --- | --- |
| App and router composition | `src/main.py`, `src/api/routes.py` |
| Data workspace API | `src/api/datawork_routes.py` |
| Folders and connections API | `src/api/folder_routes.py`, `src/api/source_routes.py` |
| Tables, SQL, inspection, imports | `src/datawork/` |
| Assistant | `src/datawork/assistant.py` |
| Source databases (read-only) | `src/sources/` |
| Platform state | `src/storage/` |
| Workbench shell | `frontend/src/workbench/` |
| Preview, SQL, notebook, assistant UI | `frontend/src/{preview,sql,notebook,assistant}/` |
| Settings | `frontend/src/settings/` |
