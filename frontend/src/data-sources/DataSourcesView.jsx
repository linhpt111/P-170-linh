/* Step 1: where the data comes from.
 *
 * Upload and database are two ways to answer one question, so they are two modes
 * of one screen rather than two flows. Whichever is chosen, the step ends the
 * same way — inspected sources with columns — and everything after it is shared.
 */

import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Save, Server, UploadCloud } from "lucide-react";
import { ConnectorSourcePanel } from "./ConnectorSourcePanel.jsx";
import { FileUploadPanel } from "./FileUploadPanel.jsx";
import { SavedConnections } from "./SavedConnections.jsx";
import { Modal } from "../shared/ui.jsx";
import { sourceCards } from "../utils/options.js";

export function DataSourcesView({
  flowMode,
  setFlowMode,
  files,
  setFiles,
  onInspectFiles,
  dbValues,
  setDbValues,
  dbStatus,
  onTestConnection,
  testingConnection,
  connections = [],
  canStoreSecrets = false,
  connectionBusyId = null,
  onUseConnection,
  onTestSavedConnection,
  onDeleteConnection,
  onSaveConnection,
  selectedSource,
  setSelectedSource,
  tables,
  selectedTable,
  setSelectedTable,
  selectedTables,
  setSelectedTables,
  dbInputMode,
  setDbInputMode,
  dbQuery,
  setDbQuery,
  listDbTables,
  autoConfigureDbFromDocs,
  onInspectDatabase,
  onInspectQuery,
  loading,
}) {
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);

  const serverConnectors = useMemo(
    () => sourceCards.filter((source) => source.category === "Databases"),
    [],
  );
  const selectedCard =
    serverConnectors.find((source) => source.id === selectedSource) || serverConnectors[0];

  useEffect(() => {
    if (flowMode !== "database" || !selectedCard?.backendType) return;
    const needsDefaults =
      dbValues.connectorId !== selectedCard.id ||
      !dbValues.type ||
      !dbValues.port ||
      (selectedCard.backendType === "sql_server" && !dbValues.driver);
    if (!needsDefaults) return;

    setDbValues((current) => ({
      ...current,
      type: selectedCard.backendType,
      port: current.port || selectedCard.defaultPort || defaultPortForEngine(selectedCard.backendType),
      driver: current.driver || selectedCard.defaultDriver || defaultDriverForEngine(selectedCard.backendType),
      connectorId: selectedCard.id,
    }));
  }, [dbValues, flowMode, selectedCard, setDbValues]);

  function chooseConnector(source) {
    setSelectedSource(source.id);
    setDbValues(() => ({
      type: source.backendType || "",
      host: "",
      port: source.defaultPort || defaultPortForEngine(source.backendType),
      database: "",
      username: "",
      password: "",
      authType: "username_password",
      accessToken: "",
      awsRegion: "",
      sslMode: "",
      driver: source.defaultDriver ?? defaultDriverForEngine(source.backendType),
      connectorId: source.id,
    }));
  }

  return (
    <section className="source-step">
      <div className="source-mode-grid">
        <button
          className={`source-mode-card ${flowMode === "upload" ? "selected" : ""}`}
          type="button"
          onClick={() => setFlowMode("upload")}
        >
          {flowMode === "upload" && <CheckCircle2 className="selected-check" size={18} />}
          <span><UploadCloud size={20} /></span>
          <strong>Upload file or folder</strong>
          <small>CSV and Excel from this machine. Multiple files and whole folders.</small>
        </button>
        <button
          className={`source-mode-card ${flowMode === "database" ? "selected" : ""}`}
          type="button"
          onClick={() => {
            setFlowMode("database");
            const current = serverConnectors.find((source) => source.id === selectedSource);
            if (!current) chooseConnector(serverConnectors[0]);
          }}
        >
          {flowMode === "database" && <CheckCircle2 className="selected-check" size={18} />}
          <span><Server size={20} /></span>
          <strong>Connect to a database</strong>
          <small>Test, save and reuse a connection. Profiling runs as queries on the source.</small>
        </button>
      </div>

      {flowMode === "upload" ? (
        <FileUploadPanel files={files} onFilesChange={setFiles} onInspect={onInspectFiles} loading={loading} />
      ) : (
        <>
          <SavedConnections
            connections={connections}
            canStoreSecrets={canStoreSecrets}
            busyId={connectionBusyId}
            onUse={onUseConnection}
            onTest={onTestSavedConnection}
            onDelete={onDeleteConnection}
          />
          <ConnectorSourcePanel
            serverConnectors={serverConnectors}
            selectedSource={selectedSource}
            selectedCard={selectedCard}
            chooseConnector={chooseConnector}
            dbValues={dbValues}
            setDbValues={setDbValues}
            dbStatus={dbStatus}
            onTestConnection={onTestConnection}
            testingConnection={testingConnection}
            onSaveConnection={() => setSaveDialogOpen(true)}
            dbInputMode={dbInputMode}
            setDbInputMode={setDbInputMode}
            dbQuery={dbQuery}
            setDbQuery={setDbQuery}
            tables={tables}
            selectedTable={selectedTable}
            setSelectedTable={setSelectedTable}
            selectedTables={selectedTables}
            setSelectedTables={setSelectedTables}
            listDbTables={listDbTables}
            autoConfigureDbFromDocs={autoConfigureDbFromDocs}
            onInspectDatabase={onInspectDatabase}
            onInspectQuery={onInspectQuery}
            loading={loading}
          />
        </>
      )}

      {saveDialogOpen ? (
        <SaveConnectionDialog
          defaultName={suggestConnectionName(dbValues, selectedCard)}
          canStoreSecrets={canStoreSecrets}
          onClose={() => setSaveDialogOpen(false)}
          onSave={async (values) => {
            await onSaveConnection?.(values);
            setSaveDialogOpen(false);
          }}
        />
      ) : null}
    </section>
  );
}

function SaveConnectionDialog({ defaultName, canStoreSecrets, onClose, onSave }) {
  const [name, setName] = useState(defaultName);
  const [savePassword, setSavePassword] = useState(false);
  const [saving, setSaving] = useState(false);

  return (
    <Modal
      title="Save connection"
      subject="The connection is tested before it is stored."
      onClose={onClose}
      asForm
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        try {
          await onSave({ name: name.trim(), savePassword });
        } finally {
          setSaving(false);
        }
      }}
      footer={
        <>
          <button className="secondary-button" type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit" disabled={!name.trim() || saving}>
            <Save size={14} /> {saving ? "Saving..." : "Save connection"}
          </button>
        </>
      }
    >
      <label>
        Name
        <input value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      </label>
      <label className="ui-switch" title={canStoreSecrets ? "Stored encrypted at rest." : "Not available: no encryption key is configured."}>
        <input
          type="checkbox"
          checked={savePassword}
          disabled={!canStoreSecrets}
          onChange={(event) => setSavePassword(event.target.checked)}
        />
        <span>Remember the password</span>
      </label>
      <p className="helper-text">
        {canStoreSecrets
          ? "The password is encrypted before it is written, and never returned to the browser."
          : "This deployment cannot store passwords. The connection is saved without one and you will be asked for it on each use."}
      </p>
    </Modal>
  );
}

function suggestConnectionName(dbValues, connector) {
  const host = String(dbValues.host || "").split(".")[0];
  const database = dbValues.database ? ` / ${dbValues.database}` : "";
  return `${host || connector?.title || "Connection"}${database}`.slice(0, 128);
}

function defaultPortForEngine(engine) {
  if (engine === "sql_server") return "1433";
  if (engine === "postgresql") return "5432";
  if (engine === "mysql") return "3306";
  return "";
}

function defaultDriverForEngine(engine) {
  if (engine === "sql_server") return "ODBC Driver 18 for SQL Server";
  return "";
}
