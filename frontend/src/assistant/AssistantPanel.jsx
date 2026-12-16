/* The assistant beside every view.
 *
 * It answers questions about the workspace tables with SQL it actually ran
 * (and the results). The context pill above the message box says which
 * tables it can see; it follows the selected table. */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Cpu,
  FileText,
  KeyRound,
  Lightbulb,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Square,
  Table2,
  X,
} from "lucide-react";
import { fetchAssistantStatus, runQuery } from "../services/dataApi.js";
import { FENCE, JOINS_IN_PROMPT, QUERY_TIMEOUT_MS, askAssistant, relationshipsFor } from "./agent.js";
import { PROVIDERS, WEBLLM_MODELS, activeLlm, providerById, webGpuAvailable, webLlmModel, webLlmNeedsDownload } from "./llm.js";
import { scopeReply } from "./scope.js";
import { useSavedKeys } from "./keys.js";
import { KeyDialog } from "./ApiKey.jsx";
import { Markdown } from "../shared/Markdown.jsx";
import { PythonCard, QueryCard } from "./QueryCard.jsx";
import { IconButton, Spinner, useContextMenu, useResizer } from "../workbench/primitives.jsx";
import { t } from "../i18n/index.js";

/* The tables a question was asked about, as one key. */
function tablesKey(tables) {
  return tables
    .map((table) => table.table_name)
    .sort()
    .join("\n");
}

/* The last ten messages asked about the same tables, as the model gets them. A
 * small model copies the SQL it sees in the conversation, so earlier turns about
 * other tables would bring their names and columns back into its answer. */
function historyOf(messages, tables) {
  return messages
    .filter((item) => item.tables === tables)
    .slice(-10)
    .map((item) => ({
      role: item.role === "user" ? "user" : "assistant",
      content: item.role === "user" ? item.text : item.response?.reply || item.text || "",
    }))
    .filter((item) => item.content);
}

// Conversations from the server-side version (built-in planner answers) were
// kept under the old key; they describe tables this browser no longer has.
const HISTORY_KEY = (workspaceId) => `vdagent.assistant.${workspaceId}`;
const OLD_HISTORY_KEY = (workspaceId) => `profiling-agent.assistant.${workspaceId}`;

export function AssistantPanel({
  apiBase,
  userId,
  workspaceId,
  datasets,
  activeDataset,
  aiPreferences,
  onUpdateAi,
  pendingPrompt,
  onOpenSql,
  onOpenNotebook,
  onOpenSettings,
  onClose,
  showToast,
  width,
  onWidthChange,
}) {
  const [messages, setMessages] = useState(() => loadHistory(workspaceId));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [extraTables, setExtraTables] = useState([]);
  const [runningQuery, setRunningQuery] = useState(null);
  // A hosted model picked or used without a key: { provider, model } while its key is asked for.
  const [askKey, setAskKey] = useState(null);
  const savedKeys = useSavedKeys();
  const abortRef = useRef(null);
  const approvedDownloads = useRef(new Set());
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const menus = useContextMenu();
  const resize = useResizer({ value: width, onChange: onWidthChange, min: 320, max: 760, invert: true });

  useEffect(() => {
    setMessages(loadHistory(workspaceId));
    setExtraTables([]);
  }, [workspaceId]);

  useEffect(() => {
    saveHistory(workspaceId, messages);
  }, [workspaceId, messages]);

  useEffect(() => {
    fetchAssistantStatus(apiBase).then(setStatus).catch(() => setStatus(null));
  }, [apiBase]);

  useEffect(() => {
    if (!pendingPrompt?.text) return;
    if (pendingPrompt.send) send(pendingPrompt.text);
    else {
      setInput(pendingPrompt.text);
      inputRef.current?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt?.nonce]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  const contextTables = useMemo(() => {
    const ids = [activeDataset?.id, ...extraTables].filter(Boolean);
    return datasets.filter((dataset) => ids.includes(dataset.id));
  }, [datasets, activeDataset, extraTables]);

  /* When the first prompt carries the relationships (JOINS_IN_PROMPT), those between the tables a
   * question would go to are looked up ahead of it, once an import has settled, so the first
   * question does not wait for them. They are kept per table shape and size, and the lookup only
   * reads the tables. */
  const askTables = contextTables.length ? contextTables : datasets;
  const askShape = askTables.map((table) => `${table.table_name}:${table.row_count}:${(table.columns || []).length}`).sort().join("|");
  useEffect(() => {
    if (!JOINS_IN_PROMPT || askTables.length < 2) return undefined;
    const timer = setTimeout(() => relationshipsFor(askTables).catch(() => {}), 2000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askShape]);

  const modelLabel = useMemo(() => describeModel(aiPreferences), [aiPreferences]);
  const serverKeys = useMemo(() => new Map((status?.providers || []).map((provider) => [provider.id, provider.configured])), [status]);

  /* Whether a request to this provider would go without any key. */
  function lacksKey(providerId) {
    const provider = providerById(providerId);
    if (!provider.needsKey || serverKeys.get(provider.id) || savedKeys[provider.id]) return false;
    return !(aiPreferences.provider === provider.id && aiPreferences.apiKey);
  }

  async function send(text = input) {
    const message = String(text || "").trim();
    if (!message || busy) return;
    setInput("");
    const tables = contextTables.length ? contextTables : datasets;
    const userMessage = { id: `u${Date.now()}`, role: "user", text: message, tables: tablesKey(tables) };
    const llm = activeLlm(aiPreferences);
    // A message the model will not get (not about the data) needs no model downloaded.
    const outside = scopeReply(message, { tables, history: historyOf(messages, userMessage.tables) });
    // A hosted model without a key: ask for it, and keep the question to send again.
    if (!outside && lacksKey(llm.provider)) {
      setInput(message);
      setAskKey({ provider: providerById(llm.provider), model: llm.model });
      return;
    }
    // A model that runs in the browser downloads once, often more than a gigabyte: ask first.
    if (!outside && llm.provider === "webllm" && webGpuAvailable() && !approvedDownloads.current.has(llm.model)) {
      setBusy(true);
      const needed = await webLlmNeedsDownload(llm.model).catch(() => false);
      setBusy(false);
      if (needed) {
        setMessages((current) => [...current, userMessage, { id: `c${Date.now()}`, role: "assistant", consent: { model: llm.model, question: message } }]);
        return;
      }
    }
    await answer(message, messages, userMessage);
  }

  /* The analyst agreed to download the model: answer the question that was waiting. */
  async function approveDownload(consentId, model, question) {
    if (busy) return;
    approvedDownloads.current.add(model);
    const index = messages.findIndex((item) => item.id === consentId);
    const earlier = messages.slice(0, Math.max(0, index - 1));
    setMessages((current) => current.filter((item) => item.id !== consentId));
    await answer(question, earlier, null);
  }

  async function answer(message, earlier, userMessage) {
    const tables = contextTables.length ? contextTables : datasets;
    const key = tablesKey(tables);
    const history = historyOf(earlier, key);
    const answerId = `a${Date.now()}`;
    const llm = activeLlm(aiPreferences);
    const provider = providerById(llm.provider);
    setMessages((current) => [
      ...current,
      ...(userMessage ? [userMessage] : []),
      { id: answerId, role: "assistant", tables: key, response: { reply: "", queries: [], streaming: true, provider: provider.label, model: llm.model || provider.defaultModel, mode: "llm" } },
    ]);
    const patch = (update) =>
      setMessages((current) => current.map((item) => (item.id === answerId ? { ...item, response: { ...item.response, ...update(item.response) } } : item)));
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await askAssistant({
        apiBase,
        llm,
        message,
        history,
        tables,
        signal: controller.signal,
        onDelta: (piece, full) => patch(() => ({ reply: full, progress: null })),
        onProgress: (report) => patch(() => ({ progress: report })),
        onStage: (stage) => patch(() => ({ stage })),
      });
      patch(() => ({ ...response, streaming: false, stage: null, progress: null }));
    } catch (problem) {
      const stopped = problem.name === "AbortError";
      setMessages((current) =>
        current.map((item) =>
          item.id !== answerId
            ? item
            : item.response?.reply && stopped
              ? { ...item, response: { ...item.response, streaming: false, stage: null, notice: "Stopped." } }
              : { id: answerId, role: "assistant", text: stopped ? "Stopped." : problem.message, error: true },
        ),
      );
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  async function rerun(messageId, query) {
    setRunningQuery(query.sql);
    try {
      const result = await runQuery(apiBase, { sql: query.sql, limit: 200, source: "assistant", timeoutMs: QUERY_TIMEOUT_MS });
      updateQuery(messageId, query.sql, { result, error: null });
    } catch (problem) {
      updateQuery(messageId, query.sql, { error: problem.message, result: null });
    } finally {
      setRunningQuery(null);
    }
  }

  function updateQuery(messageId, sql, patch) {
    setMessages((current) =>
      current.map((item) =>
        item.id === messageId && item.response
          ? { ...item, response: { ...item.response, queries: item.response.queries.map((query) => (query.sql === sql ? { ...query, ...patch } : query)) } }
          : item,
      ),
    );
  }

  function chooseModel(event) {
    const current = activeLlm(aiPreferences);
    const pick = (providerId, model) => ({
      icon: current.provider === providerId && current.model === model ? Check : Cpu,
      onClick: () => onUpdateAi({ provider: providerId, model }),
    });
    const hosted = PROVIDERS.filter((provider) => provider.proxied && provider.id !== "custom");
    const currentHosted = hosted.find((provider) => provider.id === current.provider);
    menus.openAt(
      event,
      [
        ...WEBLLM_MODELS.map((model) => ({ label: `${model.label} · in browser`, hint: model.size, ...pick("webllm", model.id) })),
        { divider: true },
        { label: `Ollama · ${current.provider === "ollama" ? current.model : providerById("ollama").defaultModel}`, hint: t("this machine"), ...pick("ollama", current.provider === "ollama" ? current.model : providerById("ollama").defaultModel) },
        { divider: true },
        ...hosted.map((provider) => {
          const model = current.provider === provider.id ? current.model : provider.defaultModel;
          const missing = lacksKey(provider.id);
          return {
            label: `${provider.label} · ${model}`,
            hint: missing ? "needs key" : savedKeys[provider.id] && !serverKeys.get(provider.id) ? "your key" : "",
            ...pick(provider.id, model),
            // Picking a model that has no key asks for one first.
            ...(missing ? { onClick: () => setAskKey({ provider, model }) } : {}),
          };
        }),
        { divider: true },
        ...(currentHosted ? [{ label: t(savedKeys[currentHosted.id] ? "Change the API key…" : "Add an API key…"), icon: KeyRound, onClick: () => setAskKey({ provider: currentHosted, model: current.model }) }] : []),
        { label: t("AI settings…"), icon: Settings, onClick: onOpenSettings },
      ],
      "Model",
    );
  }

  function chooseTables(event) {
    menus.openAt(
      event,
      datasets.map((dataset) => {
        const open = dataset.id === activeDataset?.id;
        const included = open || extraTables.includes(dataset.id);
        // Every table in use looks the same; the open one is always in, and says why.
        return {
          label: dataset.table_name,
          icon: included ? Check : Table2,
          active: included,
          hint: open ? "open table" : "",
          onClick: open
            ? undefined
            : () => setExtraTables((current) => (current.includes(dataset.id) ? current.filter((id) => id !== dataset.id) : [...current, dataset.id])),
        };
      }),
      "Tables the assistant can use",
    );
  }

  const suggestions = activeDataset ? buildSuggestions(activeDataset.table_name) : [];

  return (
    <aside className="wb-assistant" style={{ width }} aria-label={t("Assistant")}>
      <div className="wb-panel-resizer left" onMouseDown={resize} role="separator" aria-label={t("Resize assistant")} />
      <header className="wb-assistant-head">
        <strong>{t("Assistant")}</strong>
        <span className="wb-pane-spacer" />
        <button type="button" className="wb-model-pill" onClick={chooseModel} title={t("Model")}>
          <Sparkles size={12} /> {modelLabel} <ChevronDown size={11} />
        </button>
        <IconButton icon={RefreshCw} label={t("New conversation")} size={14} onClick={() => setMessages([])} />
        <IconButton icon={X} label={t("Close assistant")} size={14} onClick={onClose} />
      </header>

      <div className="wb-assistant-body" ref={scrollRef}>
        {!messages.length ? (
          <div className="wb-assistant-empty">
            <Sparkles size={22} />
            <h3>{t("Ask about your data")}</h3>
            <p>
              {activeDataset
                ? <>{t("Questions go to")}{" "}<code>{activeDataset.table_name}</code>{contextTables.length > 1 ? ` and ${contextTables.length - 1} more` : ""}{t(". Answers come with the SQL that produced them.")}</>
                : datasets.length
                  ? t("Select a table, or ask across every table in the workspace.")
                  : t("Import a table first, then ask anything about it.")}
            </p>
            {suggestions.length ? (
              <div className="wb-suggestions">
                <span><Lightbulb size={12} />{" "}{t("Try")}</span>
                {suggestions.map((item) => (
                  <button key={t(item.title)} type="button" className="wb-suggestion" onClick={() => send(item.prompt)}>
                    <strong>{t(item.title)}</strong>
                    <small>{item.prompt}</small>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {messages.map((message) =>
          message.role === "user" ? (
            <div key={message.id} className="wb-msg user"><p>{t(message.text)}</p></div>
          ) : message.consent ? (
            <DownloadConsent
              key={message.id}
              model={webLlmModel(message.consent.model)}
              disabled={busy}
              onApprove={() => approveDownload(message.id, message.consent.model, message.consent.question)}
              onChooseAnother={onOpenSettings}
            />
          ) : message.error ? (
            <div key={message.id} className="wb-msg agent error">
              <AlertCircle size={14} />
              <span>{t(message.text)}</span>
              {/key|401|model|provider/i.test(message.text) ? (
                <button type="button" className="wb-link" onClick={onOpenSettings}><Settings size={12} />{" "}{t("AI settings")}</button>
              ) : null}
            </div>
          ) : (
            <AssistantAnswer
              key={message.id}
              message={message}
              runningQuery={runningQuery}
              onRun={(query) => rerun(message.id, query)}
              onOpenSql={onOpenSql}
              onOpenNotebook={onOpenNotebook}
              showToast={showToast}
            />
          ),
        )}
      </div>

      <div className="wb-assistant-context">
        <button type="button" className="wb-context-pill" onClick={chooseTables} title={t("Choose the tables in context")}>
          {contextTables.length ? <FileText size={13} /> : <Table2 size={13} />}
          <span>{contextTables.length ? `${contextTables[0].table_name}${contextTables.length > 1 ? ` +${contextTables.length - 1}` : ""}` : t("All tables")}</span>
          <ChevronDown size={11} />
        </button>
      </div>

      <form
        className="wb-assistant-input"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <textarea
          ref={inputRef}
          rows={2}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
          placeholder={messages.length ? t("Ask a follow-up question") : t("Ask about your data")}
          aria-label={t("Message")}
        />
        <div className="wb-assistant-send">
          <kbd className="wb-kbd" title={t("Enter to send · Shift+Enter for a new line")}>↵</kbd>
          {busy ? (
            <button type="button" className="wb-send stop" onClick={() => abortRef.current?.abort()} aria-label={t("Stop")}><Square size={13} /></button>
          ) : (
            <button type="submit" className="wb-send" disabled={!input.trim()} aria-label={t("Send")}><Send size={14} /></button>
          )}
        </div>
      </form>
      {menus.element}
      {askKey ? (
        <KeyDialog
          provider={askKey.provider}
          onClose={() => setAskKey(null)}
          onSaved={(where) => {
            onUpdateAi({ provider: askKey.provider.id, model: askKey.model });
            setAskKey(null);
            showToast?.(where === "tab" ? t("Key kept for this tab only.") : t("Key saved, encrypted in this browser."), "success");
            inputRef.current?.focus();
          }}
        />
      ) : null}
    </aside>
  );
}

/* Asked before an in-browser model is downloaded for the first time. */
function DownloadConsent({ model, disabled, onApprove, onChooseAnother }) {
  return (
    <div className="wb-msg agent consent" role="group" aria-label={t("Download the model?")}>
      <p>
        <strong>{t(model.label)}</strong>{" "}
        {t("runs in this browser. The first time, it downloads")}{" "}<strong>{model.size || t("its weights")}</strong>
        {t("; the browser keeps it, so later questions start at once. Nothing you ask leaves this computer.")}
      </p>
      <div className="wb-consent-actions">
        <button type="button" className="primary-button" onClick={onApprove} disabled={disabled}>{t("Download and answer")}</button>
        <button type="button" className="secondary-button" onClick={onChooseAnother}>{t("Choose another model")}</button>
      </div>
    </div>
  );
}

function AssistantAnswer({ message, runningQuery, onRun, onOpenSql, onOpenNotebook, showToast }) {
  const { response } = message;
  const segments = useMemo(() => splitReply(response.reply || ""), [response.reply]);
  let sqlIndex = 0;
  const waiting = response.streaming && !response.reply;
  return (
    <div className={`wb-msg agent answer ${response.streaming ? "streaming" : ""}`}>
      {response.notice ? <div className="wb-notice"><AlertCircle size={13} /> {response.notice}</div> : null}
      {!response.streaming && response.unverified?.length ? (
        <div className="wb-notice" role="note">
          <AlertCircle size={13} />{" "}
          {response.queries?.length
            ? t("The text gives numbers that no query here produced ({numbers}); rely on the results under each query.", { numbers: response.unverified.slice(0, 4).join(", ") })
            : t("No query ran for this answer, so its numbers ({numbers}) were not computed from your data.", { numbers: response.unverified.slice(0, 4).join(", ") })}
        </div>
      ) : null}
      {response.progress ? (
        <div className="wb-model-progress" role="status">
          <span>{response.progress.text || t("Loading the model")}</span>
          <progress max={1} value={response.progress.progress || 0} />
        </div>
      ) : waiting ? (
        <Spinner size={13} label={t("Thinking")} />
      ) : null}
      {segments.map((segment, index) => {
        if (segment.type === "markdown") return segment.text.trim() ? <Markdown key={index}>{t(segment.text)}</Markdown> : null;
        if (segment.type === "python") return <PythonCard key={index} code={segment.code} onOpenNotebook={onOpenNotebook} showToast={showToast} />;
        const query = response.queries[sqlIndex] || { sql: segment.code };
        sqlIndex += 1;
        return (
          <QueryCard
            key={index}
            query={query}
            running={runningQuery === query.sql || (response.streaming && !segment.open && !query.result && !query.error)}
            onRun={onRun}
            onOpenSql={onOpenSql}
            showToast={showToast}
          />
        );
      })}
      {response.summary ? (
        <div className="wb-answer-summary">
          <strong>{t("Answer")}</strong>
          <Markdown>{response.summary}</Markdown>
        </div>
      ) : null}
      {response.stage ? <Spinner size={12} label={response.stage} /> : null}
      {!response.streaming ? (
        <span className="wb-answer-meta">{response.mode === "builtin" ? t("Built-in analysis") : response.mode === "scope" ? "VDAgent" : `${response.provider} · ${response.model}`}</span>
      ) : null}
    </div>
  );
}

/* Prose and code blocks in order. While a reply streams in, an unclosed block
 * is shown as code too, marked `open`. */
function splitReply(reply) {
  const segments = [];
  let last = 0;
  let match;
  FENCE.lastIndex = 0;
  while ((match = FENCE.exec(reply))) {
    segments.push({ type: "markdown", text: reply.slice(last, match.index) });
    const language = (match[1] || "sql").toLowerCase();
    segments.push({ type: language.startsWith("py") ? "python" : "sql", code: match[2].trim() });
    last = match.index + match[0].length;
  }
  const rest = reply.slice(last);
  const open = /```(sql|duckdb|python|py)?\s*\n([\s\S]*)$/i.exec(rest);
  if (open) {
    segments.push({ type: "markdown", text: rest.slice(0, open.index) });
    const language = (open[1] || "sql").toLowerCase();
    segments.push({ type: language.startsWith("py") ? "python" : "sql", code: open[2].trim(), open: true });
  } else {
    segments.push({ type: "markdown", text: rest });
  }
  return segments;
}

function buildSuggestions(table) {
  return [
    { title: t("Explore the data"), prompt: t("Give me an overview of {table}: its size, its columns and anything unusual.", { table }) },
    { title: t("Find patterns"), prompt: t("What patterns or correlations stand out in {table}?", { table }) },
    { title: t("Check data quality"), prompt: t("Which columns of {table} have missing, duplicate or inconsistent values?", { table }) },
    { title: t("Quick stats"), prompt: t("Show the key statistics of the numeric columns in {table}.", { table }) },
  ];
}

function describeModel(preferences) {
  const llm = activeLlm(preferences);
  if (llm.provider === "webllm") return WEBLLM_MODELS.find((model) => model.id === llm.model)?.label || llm.model;
  return llm.model || providerById(llm.provider).label;
}

function loadHistory(workspaceId) {
  try {
    window.localStorage.removeItem(OLD_HISTORY_KEY(workspaceId));
    return JSON.parse(window.localStorage.getItem(HISTORY_KEY(workspaceId)) || "[]");
  } catch {
    return [];
  }
}

/* Results are not kept — they can be large and go stale; a reloaded answer
 * keeps its SQL and offers to run it again. */
function saveHistory(workspaceId, messages) {
  try {
    const slim = messages.slice(-30).map((message) =>
      message.response
        ? { ...message, response: { ...message.response, queries: message.response.queries.map(({ result, ...query }) => query) } }
        : message,
    );
    window.localStorage.setItem(HISTORY_KEY(workspaceId), JSON.stringify(slim));
  } catch {
    // History is a convenience; a full quota must not break the panel.
  }
}
