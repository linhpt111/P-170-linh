# VDAgent frontend

React/Vite app that is the whole data workbench: a file tree on the left, three
views of the selected table in the middle, and an assistant on the right. Tables
live in DuckDB-WASM in this browser (stored in OPFS), so nothing is uploaded.

```text
sidebar (folders, Remote Sources, Temporary Tables)  |  Preview · SQL · Notebook  |  Assistant
```

- **Preview**: the rows of a table, paged, sorted and searched in DuckDB-WASM.
  Column stats in the header on demand, column actions (rename, convert, trim,
  fill, delete) from the header menu, row details, split view. The **Inspector**
  shows a health score, per-column statistics, problems (each with a `SELECT` that
  shows the rows) and exports (CSV, Parquet, JSON, Excel).
- **SQL**: CodeMirror with schema-aware completion, a schema browser, paged
  results, charts (bar, line, area, pie, scatter; PNG export), tips before
  running, history, saved queries and *save result as table*. With a saved
  PostgreSQL, MySQL or MariaDB connection, queries can run on that database
  directly (read-only).
- **Notebook**: Python cells run in the browser with Pyodide (pandas, numpy,
  matplotlib). `await sql("…")`, `await load_table("t")` and
  `await save_table(df, "t")` reach the same tables; templates, a package
  installer, a variable inspector, run history and `.ipynb` import/export.
- **Assistant**: answers questions with SQL it ran here, and shows the results.
  The model sees only table structure. Models: WebLLM in the browser (WebGPU),
  Ollama on this machine, or hosted models through the bridge server.

Tables come from local files (CSV, TSV, JSON, NDJSON, Parquet, Excel, gzip), a
whole folder, the bundled samples, MotherDuck, and — through the bridge server —
public URLs, Amazon S3, Google Cloud Storage, HuggingFace, Google Sheets and saved
PostgreSQL, MySQL and MariaDB connections.

## Run locally

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

The app runs at `http://localhost:5173` and works on its own. The optional bridge
server is expected at `http://localhost:8000/api/v1`; set `VITE_API_BASE_URL` to
use another one, or change it in Settings. Notebooks download Python (about 30 MB,
from the jsDelivr CDN) the first time one opens; an in-browser model downloads its
weights (about 1 GB for the default) the first time it is used.

The dev server and `nginx.conf` send `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: credentialless`; keep them when hosting elsewhere,
the MotherDuck client needs them.

## Modules

- `engine`: DuckDB-WASM (`duckdb.js`), imports (`ingest.js`, `xlsx.js`,
  `xlsxWrite.js`), the catalog of folders, datasets, queries, notebooks and history
  (`catalog.js`), SQL scripts (`sqlScript.js`), stats and the Inspector
  (`stats.js`), and `workspace.js`, which the views call.
- `workbench`: the shell (sidebar, top bar, import dialog, split view, welcome
  tour, empty state) and preferences.
- `preview`: data grid, column headers and actions, Inspector, row details.
- `sql`: editor, schema browser, results, charts, tips, SQL text helpers.
- `notebook`: notebook UI, the Pyodide worker and its RPC bridge, templates, `.ipynb`.
- `assistant`: the assistant loop (`agent.js`), model providers (`llm.js`,
  `webllm.worker.js`), the panel and its query cards.
- `services`: `dataApi.js` and `api.js`, the calls the views make (local engine,
  or the bridge server for remote sources, connections and hosted models).
- `i18n`: English and Vietnamese.
- `styles`: `tokens.css`, `themes.css` (dark theme, accent colours), `workbench.css`.

## Tests

```powershell
npx.cmd playwright test                                  # engine + UI, desktop and mobile, server mocked
npm.cmd run test:e2e:live                                # against a running bridge server
node scripts/visual-audit.mjs                            # screenshots of every view, overflow check
```

## Bridge server

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn src.main:app --reload --port 8000
```
