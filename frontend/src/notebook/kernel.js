/* The page side of the Python worker: one kernel per open workspace. */

let sequence = 0;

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
    worker.onerror = (event) => setStatus({ status: "error", detail: event.message || "The Python worker crashed." });
    setStatus({ status: "loading", detail: "Starting Python" });
    worker.postMessage({ type: "init", context });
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
