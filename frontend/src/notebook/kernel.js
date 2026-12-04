/* The page side of the Python worker: one kernel per open workspace.
 *
 * The worker has no database of its own: sql(), load_table() and save_table()
 * arrive here as requests and run on the page's DuckDB. */

import * as workspace from "../engine/workspace.js";

let sequence = 0;

const HANDLERS = {
  async query({ sql, limit }) {
    return JSON.stringify(await workspace.runQuery({ sql, limit, source: "notebook" }));
  },
  async tableCsv({ name }) {
    const { datasets } = await workspace.tree();
    const dataset = datasets.find((item) => item.table_name.toLowerCase() === name.toLowerCase());
    if (!dataset) throw new Error(`No table named ${name}. Call tables() to list them.`);
    const { blob } = await workspace.exportDataset(dataset.id, "csv");
    return blob.text();
  },
  async saveTable({ csv, name }) {
    const [dataset] = await workspace.importSource({
      source: new File([csv], `${name}.csv`, { type: "text/csv" }),
      fileName: `${name}.csv`,
      sourceType: "notebook",
      sourceLabel: "Saved from a notebook",
    });
    return dataset.table_name;
  },
};

export function createKernel({ context, onStatus, onTablesChanged }) {
  let worker = null;
  let status = { status: "idle", detail: "" };
  const pending = new Map();

  function setStatus(next) {
    status = next;
    onStatus?.(next);
  }

  function start() {
    worker = new Worker(new URL("./pyodide.worker.js", import.meta.url));
    worker.onmessage = (event) => {
      const message = event.data;
      if (message.type === "status") return setStatus({ status: message.status, detail: message.detail });
      if (message.type === "tables-changed") return onTablesChanged?.();
      if (message.type === "rpc") return answer(message);
      const entry = pending.get(message.id);
      if (!entry) return;
      if (message.type === "output") entry.onOutput?.(message.output);
      if (message.type === "done") {
        pending.delete(message.id);
        entry.resolve({ error: message.error, elapsed: message.elapsed });
      }
      if (message.type === "variables" || message.type === "installed") {
        pending.delete(message.id);
        if (message.error && message.type === "installed") entry.reject(new Error(message.error));
        else entry.resolve(message.rows || true);
      }
    };
    // An error with no message means the worker script itself did not load
    // (offline, or a page left open across a dev-server restart).
    worker.onerror = (event) => setStatus({ status: "error", detail: event.message || "The Python worker could not load." });
    setStatus({ status: "loading", detail: "Starting Python" });
    worker.postMessage({ type: "init", context });
  }

  async function answer({ rid, method, args }) {
    const target = worker;
    try {
      const handler = HANDLERS[method];
      if (!handler) throw new Error(`Unknown request: ${method}`);
      const result = await handler(args);
      if (method === "saveTable") onTablesChanged?.();
      target?.postMessage({ type: "rpc-result", rid, result });
    } catch (problem) {
      target?.postMessage({ type: "rpc-result", rid, error: problem?.message || String(problem) });
    }
  }

  function send(type, payload, onOutput) {
    if (!worker) start();
    const id = `k${(sequence += 1)}`;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, onOutput });
      worker.postMessage({ type, id, ...payload });
    });
  }

  return {
    get status() {
      return status;
    },
    start() {
      if (!worker) start();
    },
    run(code, onOutput) {
      return send("run", { code }, onOutput);
    },
    variables() {
      return send("variables", {});
    },
    install(packages) {
      return send("install", { packages });
    },
    updateContext(next) {
      context = { ...context, ...next };
      worker?.postMessage({ type: "context", context: next });
    },
    restart() {
      worker?.terminate();
      worker = null;
      pending.forEach((entry) => entry.resolve({ error: { ename: "KernelRestarted", evalue: "The kernel was restarted.", traceback: "" } }));
      pending.clear();
      start();
    },
    dispose() {
      worker?.terminate();
      worker = null;
      pending.clear();
    },
  };
}

/* Notebook HTML (DataFrames, mostly) is rendered inline, so anything that can
 * run code is stripped first: scripts, frames, event handlers, javascript: URLs. */
export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  doc.querySelectorAll("script, iframe, object, embed, link, meta, base, form, style").forEach((node) => node.remove());
  doc.querySelectorAll("*").forEach((node) => {
    Array.from(node.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim().toLowerCase();
      if (name.startsWith("on") || ((name === "href" || name === "src" || name === "xlink:href") && value.startsWith("javascript:"))) {
        node.removeAttribute(attribute.name);
      }
    });
  });
  return doc.body.firstElementChild?.innerHTML || "";
}
