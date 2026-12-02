/* Import from the web, cloud storage, HuggingFace, Google Sheets, a database,
 * or the bundled samples. One provider list on the left, its form on the right. */

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Cloud,
  Database,
  Download,
  FileSpreadsheet,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sheet,
  Sparkles,
  X,
} from "lucide-react";
import {
  databaseConnectionFromForm,
  listSavedConnectionTables,
  saveConnection,
} from "../services/api.js";
import { importDatabase, listSamples } from "../services/dataApi.js";
import { formatBytes } from "./useDataTree.js";
import { Spinner } from "./primitives.jsx";

const PROVIDERS = [
  { id: "url", label: "Custom URL", hint: "Any public file address", icon: Link2 },
  { id: "s3", label: "Amazon S3", hint: "Public S3 buckets", icon: Cloud },
  { id: "gcs", label: "Google Cloud Storage", hint: "Public GCS buckets", icon: Cloud },
  { id: "huggingface", label: "HuggingFace", hint: "Datasets on the Hub", icon: Sparkles },
  { id: "google_sheets", label: "Google Sheets", hint: "Shared or published sheets", icon: Sheet },
  { id: "database", label: "Database", hint: "PostgreSQL, SQL Server", icon: Database },
  { id: "samples", label: "Sample datasets", hint: "Bundled with the app", icon: FileSpreadsheet },
];

const EXAMPLES = {
  url: [
    { title: "Palmer Penguins", text: "344 penguins measured on three islands.", url: "https://raw.githubusercontent.com/mwaskom/seaborn-data/master/penguins.csv", format: "CSV" },
    { title: "Titanic passengers", text: "Who survived the Titanic, with class, age and fare.", url: "https://raw.githubusercontent.com/datasciencedojo/datasets/master/titanic.csv", format: "CSV" },
    { title: "Restaurant tips", text: "244 bills with tip, party size and day.", url: "https://raw.githubusercontent.com/mwaskom/seaborn-data/master/tips.csv", format: "CSV" },
  ],
  s3: [
    { title: "NOAA weather 1763", text: "The first year of the NOAA daily weather record.", url: "s3://noaa-ghcn-pds/csv/by_year/1763.csv", format: "CSV" },
  ],
  gcs: [
    { title: "US states", text: "Names and postal codes of US states.", url: "gs://cloud-samples-data/bigquery/us-states/us-states.csv", format: "CSV" },
  ],
  huggingface: [
    { title: "Iris", text: "The classic 150-flower classification set.", dataset: "scikit-learn/iris", format: "Parquet" },
    { title: "Adult census income", text: "48k census records with income band.", dataset: "scikit-learn/adult-census-income", format: "Parquet" },
    { title: "Synthetic text-to-SQL", text: "Questions paired with SQL (test split).", dataset: "gretelai/synthetic_text_to_sql", split: "test", format: "Parquet" },
  ],
};

const PLACEHOLDERS = {
  url: "https://example.com/data.csv",
  s3: "s3://bucket/path/file.csv  or  https://bucket.s3.amazonaws.com/file.csv",
  gcs: "gs://bucket/path/file.parquet  or  https://storage.googleapis.com/bucket/file.csv",
  google_sheets: "https://docs.google.com/spreadsheets/d/…/edit#gid=0",
};

export function ImportDialog({
  apiBase,
  userId,
  workspaceId,
  folderId,
  folderName,
  initialProvider = "url",
  initialConnection,
  connections,
  onReloadConnections,
  importFromRemote,
  importFromSample,
  runImport,
  importing,
  onImported,
  onClose,
}) {
  const [provider, setProvider] = useState(initialProvider);
  const active = PROVIDERS.find((item) => item.id === provider) || PROVIDERS[0];

  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function finish(promise) {
    const created = await promise;
    if (created?.length) onImported(created);
  }

  return (
    <div className="ui-modal-backdrop" role="dialog" aria-modal="true" aria-label="Import data">
      <div className="wb-import">
        <aside className="wb-import-nav">
          <div className="wb-import-nav-head">
            <h3>Import data</h3>
            <p>Into {folderName || "Draft"}</p>
          </div>
          {PROVIDERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`wb-import-provider ${item.id === provider ? "active" : ""}`}
              onClick={() => setProvider(item.id)}
            >
              <span className="wb-import-provider-icon"><item.icon size={16} /></span>
              <span>
                <strong>{item.label}</strong>
                <small>{item.hint}</small>
              </span>
            </button>
          ))}
        </aside>
        <section className="wb-import-body">
          <header className="wb-import-head">
            <span className="wb-import-provider-icon large"><active.icon size={18} /></span>
            <div>
              <h3>{active.label}</h3>
              <p>{active.hint}</p>
            </div>
            <button type="button" className="wb-import-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
          </header>
          <div className="wb-import-content">
            {["url", "s3", "gcs", "google_sheets"].includes(provider) ? (
              <UrlPanel
                key={provider}
                provider={provider}
                importing={importing}
                onImport={(body) => finish(importFromRemote({ ...body, folder_id: folderId }))}
              />
            ) : null}
            {provider === "huggingface" ? (
              <HuggingFacePanel importing={importing} onImport={(body) => finish(importFromRemote({ ...body, folder_id: folderId }))} />
            ) : null}
            {provider === "database" ? (
              <DatabasePanel
                apiBase={apiBase}
                userId={userId}
                connections={connections}
                initialConnection={initialConnection}
                onReloadConnections={onReloadConnections}
                importing={importing}
                onImport={(body, label) =>
                  finish(runImport(label, () => importDatabase(apiBase, { ...body, user_id: userId, workspace_id: workspaceId, folder_id: folderId })))
                }
              />
            ) : null}
            {provider === "samples" ? (
              <SamplesPanel apiBase={apiBase} importing={importing} onImport={(id) => finish(importFromSample(id, folderId))} />
            ) : null}
          </div>
          <footer className="wb-import-foot">
            <ShieldCheck size={14} />
            {provider === "database"
              ? "Rows are copied into this workspace (up to the limit you set); the source database is only read."
              : provider === "samples"
                ? "Samples are small public datasets bundled with the app."
                : "Only public files can be fetched. Supports CSV, TSV, JSON, Parquet and Excel, compressed or not."}
          </footer>
        </section>
      </div>
    </div>
  );
}

function UrlPanel({ provider, importing, onImport }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const examples = EXAMPLES[provider] || [];
  const submit = (event) => {
    event.preventDefault();
    if (url.trim()) onImport({ provider, url: url.trim(), name: name.trim() || null });
  };
  return (
    <>
      <form className="wb-import-form" onSubmit={submit}>
        <label className="wb-field">
          <span>{provider === "google_sheets" ? "Sheet link" : "File address"}</span>
          <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder={PLACEHOLDERS[provider]} autoFocus />
        </label>
        <label className="wb-field">
          <span>Table name <em>optional</em></span>
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Taken from the file name" />
        </label>
        <div className="wb-import-actions">
          <button type="submit" className="primary-button" disabled={!url.trim() || Boolean(importing)}>
            {importing ? <Spinner label="Importing" /> : <>Import <ArrowRight size={14} /></>}
          </button>
        </div>
      </form>
      {provider === "google_sheets" ? (
        <div className="wb-import-note">
          <strong>Before importing</strong>
          <ol>
            <li>In Google Sheets choose <b>Share → Anyone with the link (Viewer)</b>, or <b>File → Share → Publish to the web</b>.</li>
            <li>Copy the link of the tab you want — the <code>gid</code> in it picks the tab.</li>
          </ol>
        </div>
      ) : null}
      {examples.length ? (
        <Examples items={examples} importing={importing} onPick={(item) => onImport({ provider, url: item.url, name: null })} />
      ) : null}
    </>
  );
}

function HuggingFacePanel({ importing, onImport }) {
  const [dataset, setDataset] = useState("");
  const [config, setConfig] = useState("");
  const [split, setSplit] = useState("");
  const submit = (event) => {
    event.preventDefault();
    if (dataset.trim()) {
      onImport({ provider: "huggingface", dataset: dataset.trim(), config: config.trim() || null, split: split.trim() || null });
    }
  };
  return (
    <>
      <form className="wb-import-form" onSubmit={submit}>
        <label className="wb-field">
          <span>Dataset</span>
          <input value={dataset} onChange={(event) => setDataset(event.target.value)} placeholder="org/name or https://huggingface.co/datasets/org/name" autoFocus />
        </label>
        <div className="wb-field-row">
          <label className="wb-field">
            <span>Config <em>optional</em></span>
            <input value={config} onChange={(event) => setConfig(event.target.value)} placeholder="default" />
          </label>
          <label className="wb-field">
            <span>Split <em>optional</em></span>
            <input value={split} onChange={(event) => setSplit(event.target.value)} placeholder="train" />
          </label>
        </div>
        <div className="wb-import-actions">
          <button type="submit" className="primary-button" disabled={!dataset.trim() || Boolean(importing)}>
            {importing ? <Spinner label="Importing" /> : <>Import <ArrowRight size={14} /></>}
          </button>
        </div>
      </form>
      <Examples
        items={EXAMPLES.huggingface}
        importing={importing}
        onPick={(item) => onImport({ provider: "huggingface", dataset: item.dataset, split: item.split || null })}
      />
    </>
  );
}

function Examples({ items, importing, onPick }) {
  return (
    <div className="wb-import-examples">
      <h4>Example datasets</h4>
      <div className="wb-example-grid">
        {items.map((item) => (
          <article key={item.title} className="wb-example">
            <strong>{item.title}</strong>
            <p>{item.text}</p>
            <div className="wb-example-meta">
              <span className="wb-chip">{item.format}</span>
              <span className="wb-example-source" title={item.url || item.dataset}>{item.dataset || hostOf(item.url)}</span>
            </div>
            <button type="button" className="secondary-button" disabled={Boolean(importing)} onClick={() => onPick(item)}>
              <Download size={14} /> Import
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}

function SamplesPanel({ apiBase, importing, onImport }) {
  const [samples, setSamples] = useState(null);
  useEffect(() => {
    listSamples(apiBase).then(setSamples).catch(() => setSamples([]));
  }, [apiBase]);
  if (!samples) return <Spinner label="Loading samples" />;
  if (!samples.length) return <p className="wb-muted">No sample datasets are bundled with this deployment.</p>;
  return (
    <div className="wb-example-grid">
      {samples.map((sample) => (
        <article key={sample.id} className="wb-example">
          <strong>{sample.name}</strong>
          <p>{sample.description}</p>
          <div className="wb-example-meta">
            <span className="wb-chip">CSV</span>
            <span className="wb-example-source">{formatBytes(sample.size_bytes)}</span>
          </div>
          <button type="button" className="secondary-button" disabled={Boolean(importing)} onClick={() => onImport(sample.id)}>
            <Download size={14} /> Import
          </button>
        </article>
      ))}
    </div>
  );
}

const DB_TYPES = [
  { id: "postgresql", label: "PostgreSQL", port: 5432 },
  { id: "sql_server", label: "SQL Server / Azure SQL", port: 1433 },
];

function DatabasePanel({ apiBase, userId, connections, initialConnection, onReloadConnections, importing, onImport }) {
  const [connectionId, setConnectionId] = useState(initialConnection?.id || connections[0]?.id || "new");
  const [password, setPassword] = useState("");
  const [tables, setTables] = useState(null);
  const [loadingTables, setLoadingTables] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("table");
  const [table, setTable] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(100000);
  const [name, setName] = useState("");
  const [filter, setFilter] = useState("");
  const connection = connections.find((item) => item.id === connectionId);

  useEffect(() => {
    setTables(null);
    setTable("");
    setError("");
    setPassword("");
  }, [connectionId]);

  async function browse() {
    setLoadingTables(true);
    setError("");
    try {
      const result = await listSavedConnectionTables(apiBase, connectionId, { userId, password: password || null });
      setTables(result.tables || []);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setLoadingTables(false);
    }
  }

  const filtered = useMemo(
    () => (tables || []).filter((item) => `${item.schema}.${item.table}`.toLowerCase().includes(filter.toLowerCase())),
    [tables, filter],
  );

  if (connectionId === "new" || !connections.length) {
    return (
      <NewConnectionForm
        apiBase={apiBase}
        userId={userId}
        hasConnections={connections.length > 0}
        onCancel={() => setConnectionId(connections[0]?.id || "new")}
        onSaved={async (saved) => {
          await onReloadConnections();
          setConnectionId(saved.id);
        }}
      />
    );
  }

  const [schemaName, tableName] = table ? table.split("\u0000") : [null, null];
  const needsSecret = connection && !connection.has_secret;
  return (
    <div className="wb-import-form">
      <div className="wb-field-row">
        <label className="wb-field">
          <span>Connection</span>
          <select value={connectionId} onChange={(event) => setConnectionId(event.target.value)}>
            {connections.map((item) => (
              <option key={item.id} value={item.id}>{item.name} — {item.type}</option>
            ))}
            <option value="new">+ New connection…</option>
          </select>
        </label>
        {needsSecret ? (
          <label className="wb-field">
            <span><KeyRound size={12} /> Password</span>
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Not stored for this connection" />
          </label>
        ) : null}
      </div>
      <div className="wb-segmented" role="tablist">
        <button type="button" className={mode === "table" ? "active" : ""} onClick={() => setMode("table")}>Table</button>
        <button type="button" className={mode === "query" ? "active" : ""} onClick={() => setMode("query")}>SQL query</button>
      </div>
      {mode === "table" ? (
        <div className="wb-db-tables">
          {tables === null ? (
            <button type="button" className="secondary-button" onClick={browse} disabled={loadingTables || (needsSecret && !password)}>
              {loadingTables ? <Spinner label="Connecting" /> : <><RefreshCw size={14} /> Browse tables</>}
            </button>
          ) : (
            <>
              <input className="wb-db-filter" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={`Filter ${tables.length} tables`} />
              <div className="wb-db-table-list" role="listbox">
                {filtered.map((item) => {
                  const key = `${item.schema}\u0000${item.table}`;
                  return (
                    <button
                      type="button"
                      key={key}
                      role="option"
                      aria-selected={table === key}
                      className={table === key ? "selected" : ""}
                      onClick={() => {
                        setTable(key);
                        if (!name) setName(item.table);
                      }}
                    >
                      <Database size={13} /> <span className="wb-muted">{item.schema}.</span>{item.table}
                    </button>
                  );
                })}
                {!filtered.length ? <p className="wb-muted">No tables match.</p> : null}
              </div>
            </>
          )}
        </div>
      ) : (
        <label className="wb-field">
          <span>Read-only query</span>
          <textarea rows={5} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="SELECT * FROM sales.orders WHERE order_date >= '2024-01-01'" />
        </label>
      )}
      {error ? <p className="wb-error">{error}</p> : null}
      <div className="wb-field-row">
        <label className="wb-field">
          <span>Table name in workspace</span>
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder={tableName || "query_result"} />
        </label>
        <label className="wb-field">
          <span>Row limit</span>
          <input type="number" min={1} max={1000000} value={limit} onChange={(event) => setLimit(Number(event.target.value) || 1)} />
        </label>
      </div>
      <div className="wb-import-actions">
        <button
          type="button"
          className="primary-button"
          disabled={Boolean(importing) || (mode === "table" ? !table : !query.trim()) || (needsSecret && !password)}
          onClick={() =>
            onImport(
              {
                connection_id: connectionId,
                password: password || null,
                schema_name: mode === "table" ? schemaName : null,
                table_name: mode === "table" ? tableName : null,
                query: mode === "query" ? query : null,
                limit,
                name: name.trim() || null,
              },
              `Importing ${mode === "table" ? tableName : "query result"}`,
            )
          }
        >
          {importing ? <Spinner label="Importing" /> : <>Import <ArrowRight size={14} /></>}
        </button>
      </div>
    </div>
  );
}

function NewConnectionForm({ apiBase, userId, hasConnections, onCancel, onSaved }) {
  const [values, setValues] = useState({ type: "postgresql", host: "", port: "5432", database: "", username: "", password: "", name: "" });
  const [savePassword, setSavePassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const saved = await saveConnection(apiBase, {
        name: values.name || `${values.database || values.host}`,
        connectorId: values.type,
        connection: databaseConnectionFromForm({ ...values, authType: "username_password" }),
        savePassword,
        userId,
      });
      await onSaved(saved);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="wb-import-form" onSubmit={submit}>
      <p className="wb-muted">The connection is tested before it is saved. It is read through a read-only session.</p>
      <div className="wb-field-row">
        <label className="wb-field">
          <span>Type</span>
          <select
            value={values.type}
            onChange={(event) => {
              const type = DB_TYPES.find((item) => item.id === event.target.value);
              setValues((current) => ({ ...current, type: type.id, port: String(type.port) }));
            }}
          >
            {DB_TYPES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="wb-field">
          <span>Name</span>
          <input value={values.name} onChange={set("name")} placeholder="Sales warehouse" />
        </label>
      </div>
      <div className="wb-field-row">
        <label className="wb-field grow">
          <span>Host</span>
          <input value={values.host} onChange={set("host")} placeholder="db.example.com" required />
        </label>
        <label className="wb-field narrow">
          <span>Port</span>
          <input value={values.port} onChange={set("port")} inputMode="numeric" />
        </label>
      </div>
      <div className="wb-field-row">
        <label className="wb-field">
          <span>Database</span>
          <input value={values.database} onChange={set("database")} />
        </label>
        <label className="wb-field">
          <span>Username</span>
          <input value={values.username} onChange={set("username")} autoComplete="off" />
        </label>
        <label className="wb-field">
          <span>Password</span>
          <input type="password" value={values.password} onChange={set("password")} autoComplete="new-password" />
        </label>
      </div>
      <label className="wb-check">
        <input type="checkbox" checked={savePassword} onChange={(event) => setSavePassword(event.target.checked)} />
        Remember the password (encrypted; needs CONNECTION_SECRET_KEY on the server)
      </label>
      {error ? <p className="wb-error">{error}</p> : null}
      <div className="wb-import-actions">
        {hasConnections ? <button type="button" className="secondary-button" onClick={onCancel}>Cancel</button> : null}
        <button type="submit" className="primary-button" disabled={busy || !values.host}>
          {busy ? <Spinner label="Testing" /> : <><Plus size={14} /> Test and save</>}
        </button>
      </div>
    </form>
  );
}

function hostOf(url) {
  try {
    return url.startsWith("s3://") || url.startsWith("gs://") ? url.split("/")[2] : new URL(url).host;
  } catch {
    return url;
  }
}

