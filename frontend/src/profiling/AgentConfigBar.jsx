/* Ask the Agent to write or change the plan, without leaving the flow.
 *
 * The Agent is part of configuring a run, not a separate destination, so this
 * sits above the step content on every configuration screen. What it returns is
 * a draft: it edits the same config object the pickers show, and the analyst
 * sees exactly what changed before running anything.
 */

import React, { useRef, useState } from "react";
import { FileUp, HelpCircle, Sparkles, X } from "lucide-react";
import { Badge } from "../shared/ui.jsx";

const EXAMPLES = [
  "Mask every personal column and hash the customer id",
  "Only profile the revenue and region columns",
  "Check that email is never null and order id is unique",
  "Compare revenue across regions with an ANOVA",
];

export function AgentConfigBar({ busy, draft, knowledgeDocs = [], onUploadDocs, onSubmit, onDismiss }) {
  const [instruction, setInstruction] = useState("");
  const [expanded, setExpanded] = useState(false);
  const fileInputRef = useRef(null);

  function submit(event) {
    event.preventDefault();
    const text = instruction.trim();
    if (!text) return;
    onSubmit?.(text, knowledgeDocs.map((doc) => doc.id));
    setInstruction("");
  }

  return (
    <section className="agent-config-bar">
      <form className="agent-config-input" onSubmit={submit}>
        <Sparkles size={16} />
        <input
          value={instruction}
          onChange={(event) => setInstruction(event.target.value)}
          onFocus={() => setExpanded(true)}
          placeholder="Describe the profiling you want, and the Agent will configure it"
          aria-label="Describe the profiling you want"
          disabled={busy}
        />
        <button
          className="secondary-button"
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Upload a PDF or Word requirement document for the Agent to read."
        >
          <FileUp size={14} />
          {knowledgeDocs.length ? `${knowledgeDocs.length} doc(s)` : "Requirements"}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.doc,.docx,.txt,.md,.json,.csv"
          className="visually-hidden-input"
          onChange={(event) => {
            onUploadDocs?.(event.target.files);
            event.target.value = "";
          }}
        />
        <button className="primary-button" type="submit" disabled={busy || !instruction.trim()}>
          {busy ? "Thinking..." : "Configure"}
        </button>
      </form>

      {expanded && !draft ? (
        <div className="agent-config-examples">
          {EXAMPLES.map((example) => (
            <button key={example} type="button" onClick={() => setInstruction(example)}>
              {example}
            </button>
          ))}
        </div>
      ) : null}

      {draft ? (
        <div className="agent-draft">
          <header>
            <div>
              <strong>{draft.summary}</strong>
              <Badge tone={draft.used_llm ? "info" : "neutral"}>
                {draft.used_llm ? "agent" : "rule-based"}
              </Badge>
            </div>
            <button className="icon-button" type="button" onClick={onDismiss} aria-label="Dismiss">
              <X size={14} />
            </button>
          </header>

          {draft.changes?.length ? (
            <ul className="agent-draft-changes">
              {draft.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          ) : null}

          {draft.questions?.length ? (
            <div className="agent-draft-questions">
              <strong><HelpCircle size={14} /> The Agent needs to know</strong>
              <ul>
                {draft.questions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="helper-text">
            The plan below has been updated. Review it and change anything by hand before running.
          </p>
        </div>
      ) : null}
    </section>
  );
}
