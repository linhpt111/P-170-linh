/* Connector choice, credentials, an explicit connection test, then browsing.
 *
 * Testing is a deliberate step with a visible result rather than something that
 * happens silently while typing: a connection attempt against a production
 * database is a real action, and the analyst should decide when it happens and
 * see plainly whether it worked.
 *
 * Nothing downstream unlocks until the test passes, so a failed credential is
 * caught here instead of surfacing as a confusing error three screens later.
 */

import React, { useMemo, useState } from "react";
import { CheckCircle2, Database, Plug, Save, Search, XCircle } from "lucide-react";
import { DatabaseForm } from "./DatabaseForm.jsx";
import { DatabaseTables } from "./DatabaseTables.jsx";
import { InlineStatus } from "../shared/ui.jsx";

export function ConnectorSourcePanel({
  serverConnectors,
  selectedSource,
  selectedCard,
  chooseConnector,
  dbValues,
  setDbValues,
  dbStatus,
  onTestConnection,
  testingConnection,
  onSaveConnection,
  dbInputMode,
  setDbInputMode,
  dbQuery,
  setDbQuery,
  tables,
  selectedTable,
  setSelectedTable,
  selectedTables,
  setSelectedTables,
  listDbTables,
  autoConfigureDbFromDocs,
  onInspectDatabase,
  onInspectQuery,
  loading,
}) {
  const [searchText, setSearchText] = useState("");
  const visibleSources = useMemo(
    () =>
      serverConnectors.filter((source) => {
        const haystack = `${source.title} ${source.provider} ${source.description}`.toLowerCase();
        return haystack.includes(searchText.toLowerCase());
      }),
    [searchText, serverConnectors],
  );
  const connectionOk = isConnectionOk(dbStatus);
  const adapterMissing = !selectedCard?.backendType;

  return (
    <>
      <div className="connector-shell">
        <ConnectorGallery
          sources={visibleSources}
          selectedSource={selectedSource}
          searchText={searchText}
          setSearchText={setSearchText}
          chooseConnector={chooseConnector}
        />

        <aside className="connector-detail panel">
          <span className="connector-logo large">
            {React.createElement(selectedCard.icon, { size: 28 })}
            <b>{selectedCard.monogram}</b>
          </span>
          <p className="fabric-kicker">Configure connector</p>
          <h3>{selectedCard.title}</h3>
          <p>{selectedCard.description}</p>

          <DatabaseForm values={dbValues} setValues={setDbValues} connector={selectedCard} />

          {adapterMissing ? (
            <InlineStatus tone="info">
              This connector is in the catalog but needs a backend adapter and driver before it can profile.
            </InlineStatus>
          ) : null}

          <div className="connection-test-row">
            <button
              className="primary-button"
              type="button"
              disabled={adapterMissing || testingConnection || !isReady(dbValues)}
              onClick={onTestConnection}
            >
              <Plug size={14} /> {testingConnection ? "Testing..." : "Test connection"}
            </button>
            <button
              className="secondary-button"
              type="button"
              disabled={!connectionOk}
              onClick={onSaveConnection}
              title={connectionOk ? "Save these details for reuse." : "Test the connection first."}
            >
              <Save size={14} /> Save connection
            </button>
          </div>

          <ConnectionStatus status={dbStatus} testing={testingConnection} />

          {!isReady(dbValues) && !adapterMissing ? (
            <p className="helper-text">Fill in host, port and credentials to enable the test.</p>
          ) : null}

          <div className="source-submode-tabs" role="tablist" aria-label="Database input mode">
            <button
              className={dbInputMode === "table" ? "selected" : ""}
              type="button"
              role="tab"
              aria-selected={dbInputMode === "table"}
              onClick={() => setDbInputMode("table")}
            >
              Browse tables
            </button>
            <button
              className={dbInputMode === "query" ? "selected" : ""}
              type="button"
              role="tab"
              aria-selected={dbInputMode === "query"}
              onClick={() => setDbInputMode("query")}
            >
              SQL query
            </button>
          </div>

          {dbInputMode === "table" ? (
            <div className="button-row">
              <button
                className="secondary-button"
                type="button"
                disabled={adapterMissing || !connectionOk || loading}
                onClick={listDbTables}
              >
                <Database size={14} /> Load schemas and tables
              </button>
              <button
                className="secondary-button"
                type="button"
                disabled={adapterMissing || !connectionOk || loading}
                onClick={autoConfigureDbFromDocs}
                title="Let the Agent pick tables from your uploaded requirement documents."
              >
                Agent select from docs
              </button>
            </div>
          ) : (
            <QueryPanel
              dbQuery={dbQuery}
              setDbQuery={setDbQuery}
              onInspectQuery={onInspectQuery}
              disabled={adapterMissing || !connectionOk || loading}
            />
          )}
        </aside>
      </div>

      {dbInputMode === "table" && connectionOk && tables.length > 0 ? (
        <section className="panel database-object-panel">
          <DatabaseTables
            tables={tables}
            selectedTable={selectedTable}
            setSelectedTable={setSelectedTable}
            selectedTables={selectedTables}
            setSelectedTables={setSelectedTables}
          />
          <div className="step-actions">
            <button
              className="primary-button"
              type="button"
              disabled={!selectedTables.length || loading}
              onClick={onInspectDatabase}
            >
              Inspect {selectedTables.length || ""} selected table(s)
            </button>
            <small className="helper-text">
              Inspection reads schema, row counts, sample rows, and detects sensitive columns using
              queries on the source. No table is copied here.
            </small>
          </div>
        </section>
      ) : null}
    </>
  );
}

function ConnectionStatus({ status, testing }) {
  if (testing) return <InlineStatus tone="info">Testing the connection...</InlineStatus>;
  if (!status) return null;
  const normalized = String(status).toLowerCase();
  if (normalized.includes("failed") || normalized.includes("error")) {
    return (
      <InlineStatus tone="critical">
        <XCircle size={14} /> {status}
      </InlineStatus>
    );
  }
  if (normalized.includes("ok") || normalized.includes("connected")) {
    return (
      <InlineStatus tone="success">
        <CheckCircle2 size={14} /> {status}
      </InlineStatus>
    );
  }
  return <InlineStatus tone="info">{status}</InlineStatus>;
}

function ConnectorGallery({ sources, selectedSource, searchText, setSearchText, chooseConnector }) {
  return (
    <section className="connector-gallery panel">
      <div className="connector-toolbar">
        <label className="connector-search">
          <Search size={16} />
          <input
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search connectors"
            aria-label="Search connectors"
          />
        </label>
        <span className="connector-count">{sources.length} connectors</span>
      </div>
      <div className="connector-grid">
        {sources.map((source) => {
          const Icon = source.icon;
          return (
            <button
              className={`connector-card ${selectedSource === source.id ? "selected" : ""}`}
              key={source.id}
              type="button"
              onClick={() => chooseConnector(source)}
              title={`${source.title}: ${source.description}`}
            >
              {selectedSource === source.id && <CheckCircle2 className="selected-check" size={18} />}
              <span className="connector-logo"><Icon size={20} /><b>{source.monogram}</b></span>
              <span className="connector-copy">
                <strong>{source.title}</strong>
                <small>{source.provider}</small>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function QueryPanel({ dbQuery, setDbQuery, onInspectQuery, disabled }) {
  return (
    <div className="query-panel">
      <label>
        SQL query
        <textarea
          className="query-editor"
          value={dbQuery}
          onChange={(event) => setDbQuery(event.target.value)}
          placeholder="SELECT * FROM dbo.Customers"
          rows={8}
        />
      </label>
      <p className="helper-text">Read-only SELECT only. The result set becomes the profiling scope.</p>
      <div className="button-row">
        <button
          className="primary-button"
          type="button"
          onClick={onInspectQuery}
          disabled={disabled || !dbQuery.trim()}
        >
          Inspect query result
        </button>
      </div>
    </div>
  );
}

function isConnectionOk(status) {
  const normalized = String(status || "").toLowerCase();
  return (normalized.includes("ok") || normalized.includes("connected")) && !normalized.includes("failed");
}

function isReady(values) {
  const required = [values.type, values.host, values.port];
  if (values.authType === "username_password") required.push(values.username, values.password);
  if (values.authType === "azure_ad_token" || values.authType === "gcp_service_account") {
    required.push(values.username, values.accessToken);
  }
  if (values.authType === "aws_iam") required.push(values.username, values.awsRegion);
  if (values.type === "sql_server") required.push(values.driver);
  return required.every((value) => String(value || "").trim());
}
