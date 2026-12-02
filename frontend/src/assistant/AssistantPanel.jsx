/* The assistant beside every view.
 *
 * Two agents behind one panel. "Data" answers questions about the workspace
 * tables with SQL it actually ran (and the results). "Report" talks to the
 * report agent about the profile report on screen. The context pill says which
 * tables the data assistant can see; it follows the selected table. */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Cpu,
  FileBarChart2,
  Lightbulb,
  MessageSquare,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Square,
  Table2,
  X,
} from "lucide-react";
import { askDataAssistant, fetchAssistantStatus, runQuery } from "../services/dataApi.js";
import { Markdown } from "../shared/Markdown.jsx";
import { PythonCard, QueryCard } from "./QueryCard.jsx";
import { IconButton, Spinner, useContextMenu, useResizer } from "../workbench/primitives.jsx";

const HISTORY_KEY = (workspaceId) => `profiling-agent.assistant.${workspaceId}`;
const FENCE = /```(sql|duckdb|python|py)?\s*\n([\s\S]*?)```/gi;

export function AssistantPanel({
  apiBase,
  userId,
  workspaceId,
  datasets,
  activeDataset,
  report,
  reportChat,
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
  const [agent, setAgent] = useState("data");
  const [messages, setMessages] = useState(() => loadHistory(workspaceId));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [extraTables, setExtraTables] = useState([]);
  const [runningQuery, setRunningQuery] = useState(null);
  const abortRef = useRef(null);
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
    if (report && agent === "data" && !activeDataset) setAgent("report");
    if (!report && agent === "report") setAgent("data");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(report)]);

  useEffect(() => {
    if (!pendingPrompt?.text) return;
    if (pendingPrompt.agent) setAgent(pendingPrompt.agent);
    if (pendingPrompt.send) send(pendingPrompt.text, pendingPrompt.agent || "data");
    else {
      setInput(pendingPrompt.text);
      inputRef.current?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt?.nonce]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, reportChat.messages, busy, reportChat.busy, agent]);

  const contextTables = useMemo(() => {
    const ids = [activeDataset?.id, ...extraTables].filter(Boolean);
    return datasets.filter((dataset) => ids.includes(dataset.id));
  }, [datasets, activeDataset, extraTables]);

  const modelLabel = useMemo(() => describeModel(status, aiPreferences), [status, aiPreferences]);

  async function send(text = input, target = agent) {
    const message = String(text || "").trim();
    if (!message) return;
    setInput("");
    if (target === "report") {
      reportChat.ask(message, report?.agent_run?.run_id);
      return;
    }
    if (busy) return;
    const userMessage = { id: `u${Date.now()}`, role: "user", text: message };
    const history = messages.slice(-10).map((item) => ({
      role: item.role === "user" ? "user" : "assistant",
      content: item.role === "user" ? item.text : [item.response?.reply, item.response?.summary].filter(Boolean).join("\n\n") || item.text || "",
    })).filter((item) => item.content);
    setMessages((current) => [...current, userMessage]);
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await askDataAssistant(
        apiBase,
        {
          user_id: userId,
          workspace_id: workspaceId,
          message,
          history,
          dataset_ids: contextTables.map((dataset) => dataset.id),
          active_dataset_id: activeDataset?.id || null,
          explain_results: aiPreferences.explainResults !== false,
          llm: {
            provider: aiPreferences.provider || "default",
            model: aiPreferences.model || null,
            api_key: aiPreferences.apiKey || null,
            base_url: aiPreferences.baseUrl || null,
          },
        },
        controller.signal,
      );
      setMessages((current) => [...current, { id: `a${Date.now()}`, role: "assistant", response }]);
    } catch (problem) {
      if (problem.name === "AbortError") {
        setMessages((current) => [...current, { id: `a${Date.now()}`, role: "assistant", text: "Stopped.", error: true }]);
      } else {
        setMessages((current) => [...current, { id: `a${Date.now()}`, role: "assistant", text: problem.message, error: true }]);
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  async function rerun(messageId, query) {
    setRunningQuery(query.sql);
    try {
      const result = await runQuery(apiBase, { user_id: userId, workspace_id: workspaceId, sql: query.sql, limit: 200, source: "assistant" });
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
    const providers = (status?.providers || []).filter((provider) => provider.allowed);
    menus.openAt(
      event,
      [
        {
          label: `Server default${status ? ` (${status.provider} · ${status.model})` : ""}`,
          icon: aiPreferences.provider === "default" ? Check : Cpu,
          onClick: () => onUpdateAi({ provider: "default", model: "" }),
        },
        { divider: true },
        ...providers.flatMap((provider) =>
          (provider.models.length ? provider.models : [provider.default_model || "model"]).map((model) => ({
            label: `${provider.label} · ${model}`,
            icon: aiPreferences.provider === provider.id && (aiPreferences.model || provider.default_model) === model ? Check : Cpu,
            hint: provider.configured || aiPreferences.apiKey ? "" : "needs key",
            onClick: () => onUpdateAi({ provider: provider.id, model }),
          })),
        ),
        { divider: true },
        { label: "AI settings…", icon: Settings, onClick: onOpenSettings },
      ],
      "Model",
    );
  }

  function chooseTables(event) {
    menus.openAt(
      event,
      datasets.map((dataset) => {
        const included = dataset.id === activeDataset?.id || extraTables.includes(dataset.id);
        return {
          label: dataset.table_name,
          icon: included ? Check : Table2,
          disabled: dataset.id === activeDataset?.id,
          onClick: () =>
            setExtraTables((current) => (current.includes(dataset.id) ? current.filter((id) => id !== dataset.id) : [...current, dataset.id])),
        };
      }),
      "Tables the assistant can use",
    );
  }

  const suggestions = activeDataset ? buildSuggestions(activeDataset.table_name) : [];
  const showingReport = agent === "report";

  return (
    <aside className="wb-assistant" style={{ width }} aria-label="Assistant">
      <div className="wb-panel-resizer left" onMouseDown={resize} role="separator" aria-label="Resize assistant" />
      <header className="wb-assistant-head">
        <MessageSquare size={15} />
        <strong>Assistant</strong>
        {showingReport ? (
          <span className="wb-context-pill" title={report?.source?.name}><FileBarChart2 size={12} /> {report?.source?.name || "Report"}</span>
        ) : (
          <button type="button" className="wb-context-pill" onClick={chooseTables} title="Choose the tables in context">
            <Table2 size={12} />
            {contextTables.length ? `${contextTables[0].table_name}${contextTables.length > 1 ? ` +${contextTables.length - 1}` : ""}` : "All tables"}
            <ChevronDown size={11} />
          </button>
        )}
        <span className="wb-pane-spacer" />
        {!showingReport ? (
          <button type="button" className="wb-model-pill" onClick={chooseModel} title="Model">
            <Sparkles size={12} /> {modelLabel} <ChevronDown size={11} />
          </button>
        ) : null}
        <IconButton
          icon={RefreshCw}
          label="New conversation"
          size={14}
          onClick={() => (showingReport ? reportChat.startNew() : setMessages([]))}
        />
        <IconButton icon={X} label="Close assistant" size={14} onClick={onClose} />
      </header>

      {report ? (
        <div className="wb-segmented wb-agent-switch" role="tablist">
          <button type="button" className={!showingReport ? "active" : ""} onClick={() => setAgent("data")}><Table2 size={12} /> Data</button>
          <button type="button" className={showingReport ? "active" : ""} onClick={() => setAgent("report")}><FileBarChart2 size={12} /> Report</button>
        </div>
      ) : null}

      <div className="wb-assistant-body" ref={scrollRef}>
        {showingReport ? (
          <>
            {reportChat.messages.map((message) => (
              <div key={message.id} className={`wb-msg ${message.role === "user" ? "user" : "agent"} ${message.error ? "error" : ""}`}>
                {message.role === "user" ? <p>{message.text}</p> : <Markdown>{message.text}</Markdown>}
              </div>
            ))}
            {reportChat.busy ? <div className="wb-msg agent"><Spinner size={13} label="Reading the report" /></div> : null}
          </>
        ) : (
          <>
            {!messages.length ? (
              <div className="wb-assistant-empty">
                <Sparkles size={22} />
                <h3>Ask about your data</h3>
                <p>
                  {activeDataset
                    ? <>Questions go to <code>{activeDataset.table_name}</code>{contextTables.length > 1 ? ` and ${contextTables.length - 1} more` : ""}. Answers come with the SQL that produced them.</>
                    : datasets.length
                      ? "Select a table, or ask across every table in the workspace."
                      : "Import a table first, then ask anything about it."}
                </p>
                {suggestions.length ? (
                  <div className="wb-suggestions">
                    <span><Lightbulb size={12} /> Try</span>
                    {suggestions.map((item) => (
                      <button key={item.title} type="button" className="wb-suggestion" onClick={() => send(item.prompt)}>
                        <strong>{item.title}</strong>
                        <small>{item.prompt}</small>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
            {messages.map((message) =>
              message.role === "user" ? (
                <div key={message.id} className="wb-msg user"><p>{message.text}</p></div>
              ) : message.error ? (
                <div key={message.id} className="wb-msg agent error">
                  <AlertCircle size={14} />
                  <span>{message.text}</span>
                  {/key|401|model|provider/i.test(message.text) ? (
                    <button type="button" className="wb-link" onClick={onOpenSettings}><Settings size={12} /> AI settings</button>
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
            {busy ? (
              <div className="wb-msg agent thinking">
                <Spinner size={13} label="Writing and running SQL" />
              </div>
            ) : null}
          </>
        )}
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
          placeholder={showingReport ? "Ask about this report…" : messages.length ? "Ask a follow-up question…" : "Ask about your data…"}
          aria-label="Message"
        />
        <div className="wb-assistant-send">
          <span className="wb-muted wb-small">Enter to send · Shift+Enter for a new line</span>
          {busy && !showingReport ? (
            <button type="button" className="wb-send stop" onClick={() => abortRef.current?.abort()} aria-label="Stop"><Square size={13} /></button>
          ) : (
            <button type="submit" className="wb-send" disabled={!input.trim() || (showingReport && reportChat.busy)} aria-label="Send"><Send size={14} /></button>
          )}
        </div>
      </form>
      {menus.element}
    </aside>
  );
}

function AssistantAnswer({ message, runningQuery, onRun, onOpenSql, onOpenNotebook, showToast }) {
  const { response } = message;
  const segments = useMemo(() => splitReply(response.reply), [response.reply]);
  let sqlIndex = 0;
  return (
    <div className="wb-msg agent answer">
      {response.notice ? <div className="wb-notice"><AlertCircle size={13} /> {response.notice}</div> : null}
      {segments.map((segment, index) => {
        if (segment.type === "markdown") return segment.text.trim() ? <Markdown key={index}>{segment.text}</Markdown> : null;
        if (segment.type === "python") return <PythonCard key={index} code={segment.code} onOpenNotebook={onOpenNotebook} showToast={showToast} />;
        const query = response.queries[sqlIndex] || { sql: segment.code };
        sqlIndex += 1;
        return (
          <QueryCard
            key={index}
            query={query}
            running={runningQuery === query.sql}
            onRun={onRun}
            onOpenSql={onOpenSql}
            showToast={showToast}
          />
        );
      })}
      {response.summary ? (
        <div className="wb-answer-summary">
          <strong>Answer</strong>
          <Markdown>{response.summary}</Markdown>
        </div>
      ) : null}
      <span className="wb-answer-meta">{response.mode === "builtin" ? "Built-in analysis" : `${response.provider} · ${response.model}`}</span>
    </div>
  );
}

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
  segments.push({ type: "markdown", text: reply.slice(last) });
  return segments;
}

function buildSuggestions(table) {
  return [
    { title: "Explore the data", prompt: `Give me an overview of ${table}: its size, its columns and anything unusual.` },
    { title: "Find patterns", prompt: `What patterns or correlations stand out in ${table}?` },
    { title: "Check data quality", prompt: `Which columns of ${table} have missing, duplicate or inconsistent values?` },
    { title: "Quick stats", prompt: `Show the key statistics of the numeric columns in ${table}.` },
  ];
}

function describeModel(status, preferences) {
  if (!preferences.provider || preferences.provider === "default") {
    if (!status) return "Default";
    return status.configured ? status.model : "Built-in";
  }
  const provider = status?.providers?.find((item) => item.id === preferences.provider);
  return preferences.model || provider?.default_model || preferences.provider;
}

function loadHistory(workspaceId) {
  try {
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
