/* Import from the web, cloud storage, HuggingFace, MotherDuck, PostgreSQL or
 * the bundled samples. One provider list on the left, its form on the right.
 * Whatever the source, the rows end up in this browser's DuckDB. */

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  Cloud,
  Database,
  Download,
  Feather,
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
  DATABASE_TYPES,
  databaseConnectionFromForm,
  databaseLabel,
  listSavedConnectionTables,
  saveConnection,
} from "../services/api.js";
import { folderNamed, importDatabase, importMotherDuck, listSamples } from "../services/dataApi.js";
import { formatBytes } from "./useDataTree.js";
import { Spinner } from "./primitives.jsx";
import { t } from "../i18n/index.js";

const PROVIDERS = [
  { id: "url", label: "Custom URL", hint: "Any public file address", icon: Link2 },
  { id: "s3", label: "Amazon S3", hint: "Public S3 buckets", icon: Cloud },
  { id: "gcs", label: "Google Cloud Storage", hint: "Public GCS buckets", icon: Cloud },
  { id: "huggingface", label: "HuggingFace", hint: "Datasets on the Hub", icon: Sparkles },
  { id: "google_sheets", label: "Google Sheets", hint: "Shared or published sheets", icon: Sheet },
  { id: "motherduck", label: "MotherDuck", hint: "Cloud DuckDB", icon: Feather },
  { id: "database", label: "Database", hint: "PostgreSQL, MySQL, MariaDB", icon: Database },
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
    <div className="ui-modal-backdrop" role="dialog" aria-modal="true" aria-label={t("Import data")}>
      <div className="wb-import">
        <aside className="wb-import-nav">
          <div className="wb-import-nav-head">
            <h3>{t("Import data")}</h3>
            <p>{t("Into")}{" "}{folderName || t("Draft")}</p>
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
                <strong>{t(item.label)}</strong>
                <small>{t(item.hint)}</small>
              </span>
            </button>
          ))}
        </aside>
        <section className="wb-import-body">
          <header className="wb-import-head">
            <span className="wb-import-provider-icon large"><active.icon size={18} /></span>
            <div>
              <h3>{t(active.label)}</h3>
              <p>{t(active.hint)}</p>
            </div>
            <button type="button" className="wb-import-close" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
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
                onImport={(bodies, label) =>
                  finish(
                    runImport(label, () =>
                      importDatabaseTables(
                        apiBase,
                        bodies.map((body) => ({ ...body, user_id: userId, workspace_id: workspaceId, folder_id: folderId })),
                      ),
                    ),
                  )
                }
              />
            ) : null}
            {provider === "motherduck" ? (
              <MotherDuckPanel
                importing={importing}
                onImport={(ref) => finish(runImport(`Importing ${ref.table} from MotherDuck`, () => importMotherDuck({ ...ref, folderId })))}
              />
            ) : null}
            {provider === "samples" ? (
              <SamplesPanel apiBase={apiBase} importing={importing} onImport={(id) => finish(importFromSample(id, folderId))} />
            ) : null}
          </div>
          <footer className="wb-import-foot">
            <ShieldCheck size={14} />
            {provider === "database"
              ? t("Rows are copied into this browser (up to the limit you set); the source database is only read, through a read-only session.")
              : provider === "motherduck"
                ? t("Your token stays in this browser and is sent only to MotherDuck. Rows are copied into this browser.")
                : provider === "samples"
                ? t("Samples are small public datasets bundled with the app.")
                : t("Only public files can be fetched. Supports CSV, TSV, JSON, Parquet and Excel, compressed or not.")}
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
          <span>{provider === "google_sheets" ? t("Sheet link") : t("File address")}</span>
          <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder={PLACEHOLDERS[provider]} autoFocus />
        </label>
        <label className="wb-field">
          <span>{t("Table name")}{" "}<em>{t("optional")}</em></span>
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder={t("Taken from the file name")} />
        </label>
        <div className="wb-import-actions">
          <button type="submit" className="primary-button" disabled={!url.trim() || Boolean(importing)}>
            {importing ? <Spinner label={t("Importing")} /> : <>{t("Import")}{" "}<ArrowRight size={14} /></>}
          </button>
        </div>
      </form>
      {provider === "google_sheets" ? (
        <div className="wb-import-note">
          <strong>{t("Before importing")}</strong>
          <ol>
            <li>{t("In Google Sheets choose")}{" "}<b>{t("Share → Anyone with the link (Viewer)")}</b>{t(", or")}{" "}<b>{t("File → Share → Publish to the web")}</b>.</li>
            <li>{t("Copy the link of the tab you want — the")}{" "}<code>gid</code>{" "}{t("in it picks the tab.")}</li>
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
          <span>{t("Dataset")}</span>
          <input value={dataset} onChange={(event) => setDataset(event.target.value)} placeholder={t("org/name or https://huggingface.co/datasets/org/name")} autoFocus />
        </label>
        <div className="wb-field-row">
          <label className="wb-field">
            <span>{t("Config")}{" "}<em>{t("optional")}</em></span>
            <input value={config} onChange={(event) => setConfig(event.target.value)} placeholder={t("default")} />
          </label>
          <label className="wb-field">
            <span>{t("Split")}{" "}<em>{t("optional")}</em></span>
            <input value={split} onChange={(event) => setSplit(event.target.value)} placeholder={t("train")} />
          </label>
        </div>
        <div className="wb-import-actions">
          <button type="submit" className="primary-button" disabled={!dataset.trim() || Boolean(importing)}>
            {importing ? <Spinner label={t("Importing")} /> : <>{t("Import")}{" "}<ArrowRight size={14} /></>}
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
      <h4>{t("Example datasets")}</h4>
      <div className="wb-example-grid">
        {items.map((item) => (
          <article key={t(item.title)} className="wb-example">
            <strong>{t(item.title)}</strong>
            <p>{t(item.text)}</p>
            <div className="wb-example-meta">
              <span className="wb-chip">{item.format}</span>
              <span className="wb-example-source" title={item.url || item.dataset}>{item.dataset || hostOf(item.url)}</span>
            </div>
            <button type="button" className="secondary-button" disabled={Boolean(importing)} onClick={() => onPick(item)}>
              <Download size={14} />{" "}{t("Import")}</button>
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
  if (!samples) return <Spinner label={t("Loading samples")} />;
  if (!samples.length) return <p className="wb-muted">{t("No sample datasets are bundled with this deployment.")}</p>;
  return (
    <div className="wb-example-grid">
      {samples.map((sample) => (
        <article key={sample.id} className="wb-example">
          <strong>{sample.name}</strong>
          <p>{t(sample.description)}</p>
          <div className="wb-example-meta">
            <span className="wb-chip">{t("CSV")}</span>
            <span className="wb-example-source">{formatBytes(sample.size_bytes)}</span>
          </div>
          <button type="button" className="secondary-button" disabled={Boolean(importing)} onClick={() => onImport(sample.id)}>
            <Download size={14} />{" "}{t("Import")}</button>
        </article>
      ))}
    </div>
  );
}


/* Tables from a database, one after another, each into its schema's folder when
 * it names one. A failure stops the rest and says how many had come in; those
 * stay in the workspace. */
async function importDatabaseTables(apiBase, bodies) {
  const created = [];
  for (const { folder_name: folderName, ...body } of bodies) {
    try {
      const folderId = folderName ? await folderNamed(folderName) : body.folder_id;
      created.push(await importDatabase(apiBase, { ...body, folder_id: folderId }));
    } catch (problem) {
      if (bodies.length === 1) throw problem;
      const before = created.length ? ` ${created.length} of ${bodies.length} tables were imported before it.` : "";
      throw new Error(`${body.schema_name}.${body.table_name}: ${problem.message}${before}`);
    }
  }
  return created;
}

const tableKey = (item) => `${item.schema}\u0000${item.table}`;

/* The schema a connection reads when none is named: PostgreSQL's public, the
 * connection's own database on MySQL and MariaDB. */
function defaultSchema(connection) {
  return connection?.type === "postgresql" ? "public" : connection?.database || "";
}

/* The name a source table gets in the workspace. Tables outside the default
 * schema carry it (demo.orders → demo_orders), so two tables of the same name in
 * different schemas stay apart, in SQL and for the assistant too. */
function workspaceName(connection, schema, table) {
  return schema && schema.toLowerCase() !== defaultSchema(connection).toLowerCase() ? `${schema}_${table}` : table;
}

function DatabasePanel({ apiBase, userId, connections, initialConnection, onReloadConnections, importing, onImport }) {
  const [connectionId, setConnectionId] = useState(initialConnection?.id || connections[0]?.id || "new");
  const [password, setPassword] = useState("");
  const [tables, setTables] = useState(null);
  const [loadingTables, setLoadingTables] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState("table");
  // The tables ticked, in the order they were ticked.
  const [chosen, setChosen] = useState([]);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(100000);
  const [name, setName] = useState("");
  const [filter, setFilter] = useState("");
  // Each schema's tables go into a folder of their own: "<connection> · <schema>".
  const [bySchema, setBySchema] = useState(true);
  const connection = connections.find((item) => item.id === connectionId);

  useEffect(() => {
    setTables(null);
    setChosen([]);
    setError("");
    setPassword("");
  }, [connectionId]);

  function toggle(key) {
    setChosen((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }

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

  const picked = chosen.map((key) => key.split("\u0000"));
  const single = mode === "query" || picked.length <= 1;
  const [firstSchema, firstTable] = picked[0] || [null, null];
  const folderOf = (schema) => `${connection?.name || databaseLabel(connection?.type)} · ${schema}`;
  const shownKeys = filtered.map(tableKey);
  const allShown = shownKeys.length > 0 && shownKeys.every((key) => chosen.includes(key));
  const needsSecret = connection && !connection.has_secret;
  const bodies =
    mode === "table"
      ? picked.map(([schemaName, tableName]) => ({
          connection_id: connectionId,
          password: password || null,
          schema_name: schemaName,
          table_name: tableName,
          query: null,
          limit,
          // Several tables keep their own names; one can be renamed.
          name: (single && name.trim()) || workspaceName(connection, schemaName, tableName),
          folder_name: bySchema ? folderOf(schemaName) : null,
        }))
      : [{ connection_id: connectionId, password: password || null, schema_name: null, table_name: null, query, limit, name: name.trim() || null }];
  return (
    <div className="wb-import-form">
      <div className="wb-field-row">
        <label className="wb-field">
          <span>{t("Connection")}</span>
          <select value={connectionId} onChange={(event) => setConnectionId(event.target.value)}>
            {connections.map((item) => (
              <option key={item.id} value={item.id}>{item.name} — {databaseLabel(item.type)}</option>
            ))}
            <option value="new">{t("+ New connection…")}</option>
          </select>
        </label>
        {needsSecret ? (
          <label className="wb-field">
            <span><KeyRound size={12} />{" "}{t("Password")}</span>
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={t("Not stored for this connection")} />
          </label>
        ) : null}
      </div>
      <div className="wb-segmented" role="tablist">
        <button type="button" className={mode === "table" ? "active" : ""} onClick={() => setMode("table")}>{t("Table")}</button>
        <button type="button" className={mode === "query" ? "active" : ""} onClick={() => setMode("query")}>{t("SQL query")}</button>
      </div>
      {mode === "table" ? (
        <div className="wb-db-tables">
          {tables === null ? (
            <button type="button" className="secondary-button" onClick={browse} disabled={loadingTables || (needsSecret && !password)}>
              {loadingTables ? <Spinner label={t("Connecting")} /> : <><RefreshCw size={14} />{" "}{t("Browse tables")}</>}
            </button>
          ) : (
            <>
              <div className="wb-db-list-head">
                <input className="wb-db-filter" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={`Filter ${tables.length} tables`} />
                <button
                  type="button"
                  className="secondary-button"
                  disabled={!shownKeys.length}
                  onClick={() =>
                    setChosen((current) => (allShown ? current.filter((key) => !shownKeys.includes(key)) : [...current, ...shownKeys.filter((key) => !current.includes(key))]))
                  }
                >
                  {t(allShown ? "Clear" : "Select all")}
                </button>
              </div>
              <div className="wb-db-table-list" role="listbox" aria-multiselectable="true" aria-label={t("Tables")}>
                {filtered.map((item) => {
                  const key = tableKey(item);
                  const on = chosen.includes(key);
                  return (
                    <button type="button" key={key} role="option" aria-selected={on} className={on ? "selected" : ""} onClick={() => toggle(key)}>
                      <span className={`wb-db-check ${on ? "on" : ""}`} aria-hidden="true">{on ? <Check size={11} /> : null}</span>
                      <Database size={13} /> <span className="wb-muted">{item.schema}.</span>{item.table}
                    </button>
                  );
                })}
                {!filtered.length ? <p className="wb-muted">{t("No tables match.")}</p> : null}
              </div>
            </>
          )}
        </div>
      ) : (
        <label className="wb-field">
          <span>{t("Read-only query")}</span>
          <textarea rows={5} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("SELECT * FROM sales.orders WHERE order_date >= '2024-01-01'")} />
        </label>
      )}
      {error ? <p className="wb-error">{error}</p> : null}
      {mode === "table" ? (
        <label className="wb-check">
          <input type="checkbox" checked={bySchema} onChange={(event) => setBySchema(event.target.checked)} />
          {t("Put each schema's tables in a folder of its own")}{" "}
          <span className="wb-muted">({folderOf(firstSchema || defaultSchema(connection) || "schema")})</span>
        </label>
      ) : null}
      <div className="wb-field-row">
        {single ? (
          <label className="wb-field">
            <span>{t("Table name in workspace")}</span>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder={firstTable ? workspaceName(connection, firstSchema, firstTable) : "query_result"} />
          </label>
        ) : (
          <p className="wb-field wb-muted">{t("Each table keeps its name, with its schema in front outside the default one (demo_orders). The row limit applies to each.")}</p>
        )}
        <label className="wb-field">
          <span>{t("Row limit")}</span>
          <input type="number" min={1} max={1000000} value={limit} onChange={(event) => setLimit(Number(event.target.value) || 1)} />
        </label>
      </div>
      <div className="wb-import-actions">
        <button
          type="button"
          className="primary-button"
          disabled={Boolean(importing) || (mode === "table" ? !picked.length : !query.trim()) || (needsSecret && !password)}
          onClick={() =>
            onImport(
              bodies,
              mode === "query" ? "Importing query result" : picked.length === 1 ? `Importing ${firstTable}` : `Importing ${picked.length} tables`,
            )
          }
        >
          {importing ? (
            <Spinner label={t("Importing")} />
          ) : (
            <>{mode === "table" && picked.length > 1 ? `${t("Import")} ${picked.length} ${t("tables")}` : t("Import")}{" "}<ArrowRight size={14} /></>
          )}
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
  // A new type brings its default port, unless a port of one's own was typed.
  const setType = (event) =>
    setValues((current) => {
      const type = event.target.value;
      const ownPort = current.port && current.port !== String(DATABASE_TYPES[current.type]?.port);
      return { ...current, type, port: ownPort ? current.port : String(DATABASE_TYPES[type].port) };
    });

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
      <p className="wb-muted">{t("The connection is tested before it is saved. Use a read-only account: one that can change data is refused, and the session is read-only.")}</p>
      <div className="wb-field-row">
        <label className="wb-field">
          <span>{t("Database type")}</span>
          <select value={values.type} onChange={setType} aria-label={t("Database type")}>
            {Object.entries(DATABASE_TYPES).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
          </select>
        </label>
        <label className="wb-field">
          <span>{t("Name")}</span>
          <input value={values.name} onChange={set("name")} placeholder={t("Sales warehouse")} />
        </label>
      </div>
      <div className="wb-field-row">
        <label className="wb-field grow">
          <span>{t("Host")}</span>
          <input value={values.host} onChange={set("host")} placeholder={t("db.example.com")} required />
        </label>
        <label className="wb-field narrow">
          <span>{t("Port")}</span>
          <input value={values.port} onChange={set("port")} inputMode="numeric" />
        </label>
      </div>
      <div className="wb-field-row">
        <label className="wb-field">
          <span>{t("Database")}</span>
          <input value={values.database} onChange={set("database")} />
        </label>
        <label className="wb-field">
          <span>{t("Username")}</span>
          <input value={values.username} onChange={set("username")} autoComplete="off" />
        </label>
        <label className="wb-field">
          <span>{t("Password")}</span>
          <input type="password" value={values.password} onChange={set("password")} autoComplete="new-password" />
        </label>
      </div>
      <label className="wb-check">
        <input type="checkbox" checked={savePassword} onChange={(event) => setSavePassword(event.target.checked)} />{t("Remember the password (encrypted; needs CONNECTION_SECRET_KEY on the server)")}</label>
      {error ? <p className="wb-error">{error}</p> : null}
      <div className="wb-import-actions">
        {hasConnections ? <button type="button" className="secondary-button" onClick={onCancel}>{t("Cancel")}</button> : null}
        <button type="submit" className="primary-button" disabled={busy || !values.host}>
          {busy ? <Spinner label={t("Testing")} /> : <><Plus size={14} />{" "}{t("Test and save")}</>}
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


const MOTHERDUCK_TOKEN_KEY = "vdagent.motherduck.token";

function MotherDuckPanel({ importing, onImport }) {
  const [token, setToken] = useState(() => {
    try {
      return window.localStorage.getItem(MOTHERDUCK_TOKEN_KEY) || "";
    } catch {
      return "";
    }
  });
  const [remember, setRemember] = useState(Boolean(token));
  const [tables, setTables] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState("100000");

  async function connect(event) {
    event?.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { listMotherDuckTables } = await import("../engine/motherduck.js");
      setTables(await listMotherDuckTables(token.trim()));
      try {
        if (remember) window.localStorage.setItem(MOTHERDUCK_TOKEN_KEY, token.trim());
        else window.localStorage.removeItem(MOTHERDUCK_TOKEN_KEY);
      } catch {
        // Remembering the token is a convenience only.
      }
    } catch (problem) {
      setTables(null);
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  const shown = (tables || []).filter((item) => `${item.database}.${item.schema}.${item.table}`.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div className="wb-import-form">
      <form onSubmit={connect} className="wb-field-row">
        <label className="wb-field grow">
          <span><KeyRound size={12} />{" "}{t("Access token")}</span>
          <input type="password" value={token} onChange={(event) => setToken(event.target.value)} autoComplete="off" placeholder={t("From MotherDuck → Settings → Access tokens")} />
        </label>
        <button type="submit" className="primary-button" disabled={busy || !token.trim()}>
          {busy ? <Spinner label={t("Connecting")} /> : <><ArrowRight size={14} />{" "}{t("Connect")}</>}
        </button>
      </form>
      <label className="wb-check">
        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />{t("Remember the token in this browser")}</label>
      {error ? <p className="wb-error">{error}</p> : null}
      {tables ? (
        <>
          <div className="wb-field-row">
            <label className="wb-field grow">
              <span>{t("Tables (")}{tables.length})</span>
              <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("Filter by name")} />
            </label>
            <label className="wb-field narrow">
              <span>{t("Row limit")}</span>
              <input value={limit} onChange={(event) => setLimit(event.target.value.replace(/D/g, ""))} inputMode="numeric" />
            </label>
          </div>
          <div className="wb-db-tables"><div className="wb-db-table-list" role="list">
            {shown.length ? shown.map((item) => (
              <button
                key={`${item.database}.${item.schema}.${item.table}`}
                type="button"
                disabled={Boolean(importing)}
                onClick={() => onImport({ token: token.trim(), ...item, limit: Number(limit) || 100000 })}
              >
                <Database size={13} />
                <span>{item.database}.{item.schema}.<strong>{item.table}</strong></span>
                <small>{item.rows ? `~${item.rows.toLocaleString("en-US")} rows` : ""}</small>
                <Download size={13} />
              </button>
            )) : <p className="wb-muted">{t("No tables match.")}</p>}
          </div></div>
        </>
      ) : null}
    </div>
  );
}
