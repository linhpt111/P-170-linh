import { useCallback, useEffect, useState } from "react";
import { requestJson } from "../services/api.js";

const WELCOME = {
  id: "welcome",
  role: "agent",
  text: "Ask me about this report: findings, columns, PII decisions, or what to clean first.",
};

/* The report agent: server-side conversations grounded in a saved report.
 *
 * The data assistant answers with SQL over the workspace tables; this one
 * answers from a report's findings, so it is what the Assistant panel talks to
 * while a report is open. */
export function useReportChat({ apiBase, userId }) {
  const [conversationId, setConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [messages, setMessages] = useState([WELCOME]);
  const [busy, setBusy] = useState(false);

  const loadMessages = useCallback(
    async (id) => {
      const items = await requestJson(
        `${apiBase}/conversations/${id}/messages?user_id=${encodeURIComponent(userId)}&limit=200`,
      );
      setMessages(items?.length ? items.map(toClientMessage) : [WELCOME]);
    },
    [apiBase, userId],
  );

  const loadConversations = useCallback(async () => {
    try {
      const items = await requestJson(`${apiBase}/conversations?user_id=${encodeURIComponent(userId)}&limit=50`);
      setConversations(items || []);
      return items || [];
    } catch {
      return [];
    }
  }, [apiBase, userId]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  async function ask(text, runId) {
    const message = String(text || "").trim();
    if (!message || busy) return;
    setMessages((current) => [...current, { id: `pending-${Date.now()}`, role: "user", text: message }]);
    setBusy(true);
    const post = (id) =>
      requestJson(`${apiBase}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, conversation_id: id, user_id: userId, run_id: runId || null }),
      });
    try {
      let data;
      try {
        data = await post(conversationId);
      } catch (error) {
        if (!isStaleConversation(error)) throw error;
        setConversationId(null);
        data = await post(null);
      }
      setConversationId(data.conversation_id);
      setMessages((current) => [
        ...current,
        { id: data.run_id || `agent-${Date.now()}`, role: "agent", text: data.response || "No response.", runId: data.run_id },
      ]);
      loadConversations();
    } catch (error) {
      setMessages((current) => [
        ...current,
        { id: `error-${Date.now()}`, role: "agent", text: error.message || "The report agent did not answer.", error: true },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function selectConversation(id) {
    if (!id) return;
    setConversationId(id);
    try {
      await loadMessages(id);
    } catch {
      setMessages([WELCOME]);
    }
  }

  function startNew() {
    setConversationId(null);
    setMessages([WELCOME]);
  }

  return { conversationId, conversations, messages, busy, ask, selectConversation, startNew };
}

function toClientMessage(message) {
  return { id: message.id, role: message.role, text: message.content, createdAt: message.created_at, runId: message.run_id };
}

function isStaleConversation(error) {
  const text = String(error?.message || "").toLowerCase();
  return text.includes("conversation") && (text.includes("not found") || text.includes("does not belong") || text.includes("403"));
}
