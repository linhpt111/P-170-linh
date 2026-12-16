const rootElement = document.getElementById("root");
rootElement.textContent = "Starting VDAgent...";

// VDAgent registers no service worker. One whose scope covers this page was left by another
// app that ran on this address (5173 is Vite's default port), and it can answer this app's
// requests, the data engine's worker among them, with its own files. Remove it, and if it
// already controls the page, load the page once more without it.
const SERVICE_WORKER_RELOAD = "vdagent.foreign-service-worker-removed";
navigator.serviceWorker
  ?.getRegistrations()
  .then(async (registrations) => {
    const covering = registrations.filter((registration) => window.location.href.startsWith(registration.scope));
    if (!covering.length) return;
    await Promise.all(covering.map((registration) => registration.unregister()));
    console.warn(`Removed ${covering.length} service worker(s) another app left on this address.`);
    if (navigator.serviceWorker.controller && !window.sessionStorage.getItem(SERVICE_WORKER_RELOAD)) {
      window.sessionStorage.setItem(SERVICE_WORKER_RELOAD, "1");
      window.location.reload();
    }
  })
  .catch(() => {});

// The database engine is a large WebAssembly download; start it while the interface loads.
import("./engine/duckdb.js").then((engine) => engine.database()).catch(() => {});

Promise.all([
  import("react"),
  import("react-dom/client"),
  import("./App.jsx"),
  import("./shared/ErrorBoundary.jsx"),
  import("./styles/index.css"),
])
  .then(([ReactModule, ReactDomModule, AppModule, ErrorBoundaryModule]) => {
    const React = ReactModule.default;
    const { createRoot } = ReactDomModule;
    const App = AppModule.default;
    const { ErrorBoundary } = ErrorBoundaryModule;

    createRoot(rootElement).render(
      React.createElement(
        React.StrictMode,
        null,
        React.createElement(
          ErrorBoundary,
          null,
          React.createElement(App),
        ),
      ),
    );
  })
  .catch((error) => {
    rootElement.innerHTML = `
      <div class="fatal-error">
        <strong>Frontend bootstrap error</strong>
        <pre>${escapeHtml(error?.stack || error?.message || String(error))}</pre>
      </div>
    `;
  });

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
