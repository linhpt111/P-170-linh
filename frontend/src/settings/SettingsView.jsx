/* Settings: the assistant's model, how the workbench looks, saved database
 * connections and where the browser sends its requests. Everything except the
 * connections stays in this browser. */

import React, { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Database, Download, Gauge, Palette, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { EmptyState, PageHeader, Panel, SideNav } from "../shared/ui.jsx";
import { databaseLabel, deleteConnection } from "../services/api.js";
import { fetchAssistantStatus } from "../services/dataApi.js";
import { ACCENTS, THEMES } from "../workbench/usePreferences.js";
import {
  DEFAULT_OLLAMA_URL,
  PROVIDERS,
  WEBLLM_MODELS,
  activeLlm,
  listOllamaModels,
  preloadWebLlm,
  providerById,
  webGpuAvailable,
  webLlmCached,
} from "../assistant/llm.js";
import { LANGUAGE_NAMES, t } from "../i18n/index.js";

const SECTIONS = [
  { id: "ai", label: "AI assistant", icon: Sparkles },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "connections", label: "Connections", icon: Database },
  { id: "runtime", label: "Runtime", icon: Gauge },
];

export function SettingsView({
  apiBase,
  setApiBase,
  userId,
  connections = [],
  onConnectionsChanged,
  preferences,
  onUpdatePreferences,
  onUpdateAi,
  showToast,
  initialSection = "ai",
}) {
  const [activeSection, setActiveSection] = useState(initialSection);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  const navItems = SECTIONS.map((section) => ({
    ...section,
    count: section.id === "connections" ? connections.length : undefined,
  }));

  async function removeConnection(connection) {
    try {
      await deleteConnection(apiBase, connection.id, userId);
      await onConnectionsChanged?.();
      showToast?.(`Removed "${connection.name}"`, "success");
    } catch (problem) {
      showToast?.(problem.message, "critical");
    }
  }

  return (
    <section className="settings-page">
      <PageHeader eyebrow={t("Workbench")} title={t("Settings")} description={t("Preferences for this browser and the database connections saved on the server.")} />
      <div className="settings-shell">
        <SideNav items={navItems} activeId={activeSection} onSelect={setActiveSection} ariaLabel="Settings sections" />

        <div className="settings-content">
          {activeSection === "ai" && preferences ? (
            <AiSettings apiBase={apiBase} ai={preferences.ai} onUpdateAi={onUpdateAi} />
          ) : null}

          {activeSection === "appearance" && preferences ? (
            <Panel title={t("Appearance")} description={t("How the workspace looks in this browser.")}>
              <div className="wb-setting-row">
                <span>{t("Language")}</span>
                <select value={preferences.language} onChange={(event) => onUpdatePreferences({ language: event.target.value })} aria-label={t("Language")}>
                  {Object.entries(LANGUAGE_NAMES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
              </div>
              <div className="wb-setting-row">
                <span>{t("Theme")}</span>
                <select value={preferences.theme} onChange={(event) => onUpdatePreferences({ theme: event.target.value })} aria-label={t("Theme")}>
                  {Object.entries(THEMES).map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
                </select>
              </div>
              <div className="wb-setting-row">
                <span>{t("Accent colour")}</span>
                <div className="wb-swatches">
                  {Object.entries(ACCENTS).map(([id, accent]) => (
                    <button
                      key={id}
                      type="button"
                      className={`wb-swatch ${preferences.accent === id ? "active" : ""}`}
                      style={{ background: accent.value }}
                      onClick={() => onUpdatePreferences({ accent: id })}
                      aria-label={t(accent.label)}
                      title={t(accent.label)}
                    />
                  ))}
                </div>
              </div>
              <div className="wb-setting-row">
                <span>{t("Rows per preview page")}</span>
                <select value={preferences.previewPageSize} onChange={(event) => onUpdatePreferences({ previewPageSize: Number(event.target.value) })}>
                  {[100, 500, 1000, 5000].map((size) => <option key={size} value={size}>{size.toLocaleString()}</option>)}
                </select>
              </div>
            </Panel>
          ) : null}

          {activeSection === "connections" ? (
            <Panel
              title={t("Database connections")}
              description={t("Saved from the import dialog and listed under Remote Sources. Removing one keeps the tables already imported from it.")}
              aside={`${connections.length} saved`}
            >
              {connections.length ? (
                <div className="settings-rule-list">
                  {connections.map((connection) => (
                    <article key={connection.id} className="wb-connection-row">
                      <div>
                        <strong>{connection.name}</strong>
                        <p>{databaseLabel(connection.type)} · {connection.host}{connection.port ? `:${connection.port}` : ""}/{connection.database}</p>
                        <small>
                          {connection.has_secret ? t("Password saved, encrypted") : t("Asks for the password on use")}
                          {connection.last_test_status ? ` · last test: ${connection.last_test_status}` : ""}
                        </small>
                      </div>
                      <button type="button" className="secondary-button danger" onClick={() => removeConnection(connection)}>
                        <Trash2 size={14} />{" "}{t("Remove")}</button>
                    </article>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={Database}
                  size="compact"
                  title={t("No saved connections")}
                  description={t("Connect a PostgreSQL, MySQL or MariaDB database from Import → Database; it is tested before it is saved.")}
                />
              )}
            </Panel>
          ) : null}

          {activeSection === "runtime" ? (
            <Panel title={t("Runtime")} description={t("Where this browser sends its requests.")}>
              <label>{t("API base URL")}<input value={apiBase} onChange={(event) => setApiBase(event.target.value)} />
              </label>
              <p className="helper-text">{t("Kept in this browser only. Source-database credentials are never stored here — they are saved as connections on the server, encrypted, and only when you ask for it.")}</p>
            </Panel>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/* Which model the data assistant uses. Open models run in this browser
 * (WebLLM) or on this machine (Ollama) and need no key; hosted ones go through
 * the VDAgent server. A key typed here stays in this browser and is sent only
 * with this analyst's own requests. */
function AiSettings({ apiBase, ai, onUpdateAi }) {
  const [status, setStatus] = useState(null);
  const [ollamaModels, setOllamaModels] = useState([]);
  const [ollamaError, setOllamaError] = useState("");
  const [download, setDownload] = useState(null);
  const [cached, setCached] = useState(false);
  const llm = activeLlm(ai);
  const provider = providerById(llm.provider);
  const serverProvider = status?.providers?.find((item) => item.id === llm.provider);

  useEffect(() => {
    fetchAssistantStatus(apiBase).then(setStatus).catch(() => setStatus(null));
  }, [apiBase]);

  useEffect(() => {
    if (llm.provider !== "webllm") return;
    let live = true;
    webLlmCached(llm.model).then((value) => live && setCached(value));
    return () => {
      live = false;
    };
  }, [llm.provider, llm.model, download?.done]);

  async function refreshOllama() {
    setOllamaError("");
    try {
      setOllamaModels(await listOllamaModels(ai.ollamaUrl || DEFAULT_OLLAMA_URL));
    } catch (problem) {
      setOllamaModels([]);
      setOllamaError(`${problem.message} Is Ollama running?`);
    }
  }

  useEffect(() => {
    if (llm.provider === "ollama") refreshOllama();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [llm.provider, ai.ollamaUrl]);

  async function preload() {
    setDownload({ progress: 0, text: t("Starting") });
    try {
      await preloadWebLlm(llm.model, (report) => setDownload({ progress: report.progress, text: report.text }));
      setDownload({ progress: 1, text: t("Ready"), done: true });
    } catch (problem) {
      setDownload({ error: problem.message });
    }
  }

  return (
    <Panel title={t("AI assistant")} description={t("The model that writes SQL for your questions in the Assistant panel.")}>
      <div className="form-grid">
        <label>{t("Provider")}<select value={llm.provider} onChange={(event) => onUpdateAi({ provider: event.target.value, model: "" })}>
            <optgroup label={t("Open models, no key")}>
              {PROVIDERS.filter((item) => item.open).map((item) => <option key={item.id} value={item.id}>{t(item.label)}</option>)}
            </optgroup>
            <optgroup label={t("Hosted models")}>
              {PROVIDERS.filter((item) => item.proxied).map((item) => <option key={item.id} value={item.id}>{t(item.label)}</option>)}
            </optgroup>
          </select>
        </label>

        {llm.provider === "webllm" ? (
          <label>{t("Model")}<select value={llm.model} onChange={(event) => onUpdateAi({ model: event.target.value })}>
              {WEBLLM_MODELS.map((model) => <option key={model.id} value={model.id}>{t(model.label)} · {model.size}</option>)}
            </select>
          </label>
        ) : llm.provider === "ollama" ? (
          <>
            <label>{t("Ollama address")}<input value={ai.ollamaUrl || ""} placeholder={DEFAULT_OLLAMA_URL} onChange={(event) => onUpdateAi({ ollamaUrl: event.target.value })} />
            </label>
            <label>{t("Model")}<input list="wb-ollama-models" value={ai.model || ""} placeholder={provider.defaultModel} onChange={(event) => onUpdateAi({ model: event.target.value })} />
              <datalist id="wb-ollama-models">{ollamaModels.map((model) => <option key={model} value={model} />)}</datalist>
            </label>
          </>
        ) : (
          <>
            <label>{t("Model")}<input list="wb-model-options" value={ai.model || ""} placeholder={provider.defaultModel || t("model name")} onChange={(event) => onUpdateAi({ model: event.target.value })} />
              <datalist id="wb-model-options">{provider.models.map((model) => <option key={model} value={model} />)}</datalist>
            </label>
            <label>{t("API key")}{" "}{serverProvider?.configured ? <small>{t("(optional — the server has one)")}</small> : null}
              <input type="password" value={ai.apiKey} autoComplete="off" onChange={(event) => onUpdateAi({ apiKey: event.target.value })} placeholder={t("Your key")} />
            </label>
            {llm.provider === "custom" ? (
              <label>{t("Base URL")}<input value={ai.baseUrl} onChange={(event) => onUpdateAi({ baseUrl: event.target.value })} placeholder={t("https://host/v1")} />
              </label>
            ) : null}
          </>
        )}
      </div>

      {llm.provider === "webllm" ? (
        <div className="wb-ai-status">
          {webGpuAvailable() ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
          <span>
            {!webGpuAvailable()
              ? t("This browser has no WebGPU. Use a recent Chrome or Edge on a computer, or pick Ollama or a hosted model.")
              : cached
                ? t("The model is downloaded and runs on this computer's GPU. Nothing leaves the browser.")
                : t("The model downloads once (see its size above), then runs on this computer's GPU. Nothing leaves the browser.")}
          </span>
          {webGpuAvailable() && !cached ? (
            <button type="button" className="secondary-button" onClick={preload} disabled={Boolean(download && !download.done && !download.error)}>
              <Download size={14} />{" "}{t("Download now")}</button>
          ) : null}
        </div>
      ) : null}
      {download && !download.done ? (
        <div className="wb-model-progress" role="status">
          <span>{download.error || download.text}</span>
          {!download.error ? <progress max={1} value={download.progress || 0} /> : null}
        </div>
      ) : null}
      {llm.provider === "ollama" ? (
        <div className="wb-ai-status">
          {ollamaError ? <CircleAlert size={14} /> : <CheckCircle2 size={14} />}
          <span>{ollamaError || (ollamaModels.length ? `${ollamaModels.length} models available on this machine.` : t("Looking for Ollama…"))}</span>
          <button type="button" className="secondary-button" onClick={refreshOllama}><RefreshCw size={14} />{" "}{t("Refresh")}</button>
        </div>
      ) : null}
      {provider.proxied ? (
        <div className="wb-ai-status">
          {status ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}
          <span>
            {!status
              ? t("The VDAgent server is not reachable, so hosted models cannot be used right now.")
              : serverProvider?.configured
                ? <>{t("The server holds a key for")}{" "}<b>{t(provider.label)}</b>.</>
                : <>{t("No server key is configured for")}{" "}{t(provider.label)}{t(". Add your own key above.")}</>}
          </span>
        </div>
      ) : null}

      <p className="helper-text">{t("The assistant sends your question and the structure of the tables in context (names, column types, row counts) — never their rows. Its SQL runs here, read-only, on your data in this browser.")}</p>
    </Panel>
  );
}
