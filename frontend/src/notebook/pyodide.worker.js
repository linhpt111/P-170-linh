/* Python for notebooks, in a worker so a long cell never freezes the page.
 *
 * Pyodide is fetched from its CDN the first time a notebook opens; pandas,
 * numpy and matplotlib load with it. Code reaches the workspace tables through
 * the backend API, never directly, so it sees what SQL sees and nothing more:
 *
 *   df = await sql("SELECT ...")        a query result as a DataFrame
 *   df = await load_table("orders")     a whole table as a DataFrame
 *   await save_table(df, "clean")       a DataFrame back as a new table
 *   display(obj)                        show a value without ending the cell
 */

/* global loadPyodide, importScripts */

// Everything lives inside this function: importScripts() runs pyodide.js in the
// worker's global scope, and a top-level name of ours (it was `context`) that
// pyodide.js also declares makes the import fail.
(() => {
  const PYODIDE_VERSION = "0.29.5";
  const PYODIDE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

  let pyodide = null;
  let context = null;
  let currentRun = null;

  const BOOTSTRAP = `
import io, json, base64, sys
import js
import pandas as pd

async def sql(query, limit=100000):
    """Run SQL against the workspace and return the result as a DataFrame."""
    raw = await js.wbQuery(query, limit)
    data = json.loads(raw)
    frame = pd.DataFrame(data["rows"], columns=[c["name"] for c in data["columns"]])
    for column in data["columns"]:
        if column["kind"] == "date":
            frame[column["name"]] = pd.to_datetime(frame[column["name"]], errors="coerce")
    if data.get("total_rows", 0) > len(frame):
        print(f"Note: showing {len(frame):,} of {data['total_rows']:,} rows (raise limit= to fetch more).", file=sys.stderr)
    return frame

async def load_table(name):
    """Load a whole workspace table as a DataFrame."""
    text = await js.wbTableCsv(name)
    return pd.read_csv(io.StringIO(text))

async def save_table(frame, name):
    """Save a DataFrame to the workspace as a new table."""
    buffer = io.StringIO()
    frame.to_csv(buffer, index=False)
    created = await js.wbSaveTable(buffer.getvalue(), name)
    print(f"Saved table {created}")
    return created

def tables():
    """The tables you can query, with their row counts."""
    return pd.DataFrame(json.loads(js.wbTables()))

def display(*values):
    for value in values:
        js.wbDisplay(*__wb_render(value))

def __wb_render(value):
    if hasattr(value, "_repr_html_"):
        try:
            html = value._repr_html_()
            if html:
                return ("html", html)
        except Exception:
            pass
    if "matplotlib.figure" in sys.modules:
        import matplotlib.figure
        if isinstance(value, matplotlib.figure.Figure):
            return ("image", __wb_png(value))
    return ("text", repr(value))

def __wb_png(figure):
    buffer = io.BytesIO()
    figure.savefig(buffer, format="png", bbox_inches="tight", dpi=110)
    return base64.b64encode(buffer.getvalue()).decode("ascii")

def __wb_collect_figures():
    if "matplotlib.pyplot" not in sys.modules:
        return []
    import matplotlib.pyplot as plt
    images = [__wb_png(plt.figure(number)) for number in plt.get_fignums()]
    plt.close("all")
    return images

def __wb_variables():
    import types
    hidden = {"sql", "load_table", "save_table", "tables", "display", "pd", "js", "io", "json", "base64", "sys"}
    rows = []
    for name, value in list(globals().items()):
        if name.startswith("_") or name in hidden or isinstance(value, types.ModuleType) or callable(value) and not hasattr(value, "shape"):
            continue
        kind = type(value).__name__
        shape = ""
        if hasattr(value, "shape"):
            shape = " × ".join(str(part) for part in value.shape)
        elif hasattr(value, "__len__") and not isinstance(value, str):
            try:
                shape = str(len(value))
            except Exception:
                shape = ""
        preview = repr(value)
        rows.append({"name": name, "type": kind, "shape": shape, "preview": preview[:120]})
    return json.dumps(rows)
  `;

  function post(message) {
    self.postMessage(message);
  }

  async function api(path, options = {}) {
    const response = await fetch(`${context.apiBase}${path}`, options);
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { detail: text };
    }
    if (!response.ok) throw new Error((data && (data.detail || data.message)) || `Request failed (${response.status})`);
    return { data, text };
  }

  self.wbQuery = async (query, limit) => {
    const { text } = await api("/data/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: context.userId,
        workspace_id: context.workspaceId,
        sql: String(query),
        limit: Math.min(Number(limit) || 100000, 100000),
        source: "notebook",
      }),
    });
    return text;
  };

  self.wbTableCsv = async (name) => {
    const dataset = context.datasets.find((item) => item.table_name.toLowerCase() === String(name).toLowerCase());
    if (!dataset) throw new Error(`No table named ${name}. Call tables() to list them.`);
    const response = await fetch(
      `${context.apiBase}/data/datasets/${dataset.id}/export?user_id=${encodeURIComponent(context.userId)}&format=csv`,
    );
    if (!response.ok) throw new Error(`Could not load ${name} (${response.status})`);
    return response.text();
  };

  self.wbSaveTable = async (csvText, name) => {
    const form = new FormData();
    form.append("files", new Blob([csvText], { type: "text/csv" }), `${String(name).replace(/\.csv$/i, "")}.csv`);
    form.append("user_id", context.userId);
    form.append("workspace_id", context.workspaceId);
    const { data } = await api("/data/import/files", { method: "POST", body: form });
    post({ type: "tables-changed" });
    return data[0].table_name;
  };

  self.wbTables = () =>
    JSON.stringify(context.datasets.map((item) => ({ table: item.table_name, rows: item.row_count, columns: item.column_count })));

  self.wbDisplay = (kind, payload) => {
    if (!currentRun) return;
    post({ type: "output", id: currentRun, output: toOutput(kind, payload) });
  };

  function toOutput(kind, payload) {
    if (kind === "html") return { type: "html", html: String(payload) };
    if (kind === "image") return { type: "image", data: String(payload) };
    return { type: "text", text: String(payload) };
  }

  async function init(message) {
    context = message.context;
    post({ type: "status", status: "loading", detail: "Downloading Python" });
    importScripts(`${PYODIDE_URL}pyodide.js`);
    pyodide = await loadPyodide({ indexURL: PYODIDE_URL });
    post({ type: "status", status: "loading", detail: "Loading pandas, numpy and matplotlib" });
    await pyodide.loadPackage(["micropip", "pandas", "numpy", "matplotlib"]);
    pyodide.setStdout({ batched: (text) => currentRun && post({ type: "output", id: currentRun, output: { type: "stream", name: "stdout", text: `${text}\n` } }) });
    pyodide.setStderr({ batched: (text) => currentRun && post({ type: "output", id: currentRun, output: { type: "stream", name: "stderr", text: `${text}\n` } }) });
    // Figures are collected after each cell, so show() has nothing to do; making
    // it a no-op also silences the "non-interactive backend" warning.
    await pyodide.runPythonAsync(
      "import matplotlib\nmatplotlib.use('agg')\nimport matplotlib.pyplot as plt\nplt.show = lambda *args, **kwargs: None",
    );
    await pyodide.runPythonAsync(BOOTSTRAP);
    post({ type: "status", status: "ready", detail: `Python ${pyodide.version}` });
  }

  async function run(message) {
    currentRun = message.id;
    const started = performance.now();
    let error = null;
    try {
      await pyodide.loadPackagesFromImports(message.code, {
        // Only real downloads are worth a line; "already loaded" is noise.
        messageCallback: (text) =>
          /^Loading /.test(text) &&
          post({ type: "output", id: message.id, output: { type: "stream", name: "stderr", text: `${text}\n` } }),
      });
      const value = await pyodide.runPythonAsync(message.code);
      if (value !== undefined && value !== null) {
        const render = pyodide.globals.get("__wb_render");
        const [kind, payload] = render(value).toJs();
        render.destroy?.();
        post({ type: "output", id: message.id, output: toOutput(kind, payload) });
      }
      if (value && typeof value.destroy === "function") value.destroy();
    } catch (problem) {
      error = formatPythonError(problem);
    }
    try {
      const collect = pyodide.globals.get("__wb_collect_figures");
      const images = collect().toJs();
      collect.destroy?.();
      images.forEach((data) => post({ type: "output", id: message.id, output: { type: "image", data } }));
    } catch {
      // A failed figure export must not hide the cell's own result.
    }
    currentRun = null;
    post({ type: "done", id: message.id, error, elapsed: Math.round(performance.now() - started) });
  }

  function formatPythonError(problem) {
    const text = String(problem?.message || problem);
    const lines = text.split("\n").filter((line) => !line.includes('File "/lib/python') && !line.includes("pyodide/_base.py") && !line.includes("eval_code"));
    const last = lines.filter(Boolean).pop() || text;
    const [ename, ...rest] = last.split(":");
    return { ename: ename.trim(), evalue: rest.join(":").trim(), traceback: lines.join("\n").trim() };
  }

  async function variables(message) {
    try {
      const fn = pyodide.globals.get("__wb_variables");
      const rows = JSON.parse(fn());
      fn.destroy?.();
      post({ type: "variables", id: message.id, rows });
    } catch (problem) {
      post({ type: "variables", id: message.id, rows: [], error: String(problem) });
    }
  }

  async function install(message) {
    try {
      const micropip = pyodide.pyimport("micropip");
      await micropip.install(message.packages);
      post({ type: "installed", id: message.id });
    } catch (problem) {
      post({ type: "installed", id: message.id, error: String(problem?.message || problem) });
    }
  }

  self.onmessage = async (event) => {
    const message = event.data;
    try {
      if (message.type === "init") await init(message);
      else if (message.type === "context") context = { ...context, ...message.context };
      else if (message.type === "run") await run(message);
      else if (message.type === "variables") await variables(message);
      else if (message.type === "install") await install(message);
    } catch (problem) {
      post({ type: "status", status: "error", detail: String(problem?.message || problem) });
    }
  };
})();
