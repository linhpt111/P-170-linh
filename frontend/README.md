# Profiling Platform Frontend

React/Vite UI for the profiling agent, built as a single workbench: a file tree on
the left, four views of the selected table in the middle, and an assistant on the
right.

```text
sidebar (workspace files)  |  Preview · SQL · Notebook · Profile  |  Assistant
```

- **Preview**: the rows of a table, paged and sorted on the server. Each column
  header shows a small distribution. The **Inspector** shows a health score,
  per-column statistics, the problems found (each with SQL that shows or fixes
  them) and exports.
- **SQL**: CodeMirror with schema-aware completion, a schema browser, paged
  results, a chart of the result, history, saved queries and *save result as
  table*.
- **Notebook**: Python cells run in the browser with Pyodide (pandas, numpy,
  matplotlib). `await sql("…")`, `await load_table("t")` and
  `await save_table(df, "t")` reach the workspace tables. The notebook view also
  has templates, a package installer, a variable inspector and `.ipynb`
  import/export.
- **Profile**: the governed profiling flow (columns → checks → review → run), its
  report and statistical tests, fed with the selected table.
- **Assistant**: the *Data* assistant answers questions about the tables with SQL
  it actually ran, and shows the results. The *Report* assistant talks about the
  report on screen.

Tables come from file uploads (CSV, TSV, JSON, Parquet, Excel), a whole folder,
public URLs, Amazon S3, Google Cloud Storage, HuggingFace, Google Sheets, saved
database connections, or the bundled samples.

## Run locally

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

The frontend runs at `http://localhost:5173`. By default it calls the backend at
`http://localhost:8000/api/v1`. Set `VITE_API_BASE_URL` to use another one, or
change it in Settings → Runtime. Notebooks download Python (about 30 MB, from the
jsDelivr CDN) the first time one opens.

## Modules

- `workbench`: the shell (sidebar, top bar, import dialog, empty state) and the
  hooks that own shared state (workspaces, tables, reports, governance,
  preferences).
- `preview`: data grid, column headers, Inspector, row details, column actions.
- `sql`: editor, schema browser, results, charts, SQL text helpers.
- `notebook`: notebook UI, the Pyodide worker and its client, templates, `.ipynb`.
- `assistant`: the assistant panel and its query cards.
- `profile`: the Profile view wrapping `profiling`, `results` and tests.
- `profiling`, `results`, `review`, `history`, `settings`, `data-sources`:
  the profiling flow, report, review center, history and settings screens.
- `services`: `api.js` (profiling and platform API) and `dataApi.js` (data
  workspace API).
- `styles`: `tokens.css` (design tokens), `themes.css` (dark theme and accent
  colours), `workbench.css` (the shell) plus the screen stylesheets.

## Tests

```powershell
npx.cmd playwright test e2e/app.spec.js             # shell, against a mocked API
npx.cmd playwright test e2e/profiling-flow.spec.js  # profiling, against a running backend
node scripts/visual-audit.mjs                       # screenshots of every view, desktop and mobile
```

## Backend

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn src.main:app --reload --port 8000
```
