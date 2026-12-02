import { useCallback, useEffect, useState } from "react";
import { requestJson } from "../services/api.js";

/* Agent runs, their trace, and the human-in-the-loop queue.
 *
 * Polled while something can still change it (a report or the review page is
 * open), so a decision made elsewhere shows up without a reload. */
export function useGovernance({ apiBase, userId, runTask, showToast, runId, poll }) {
  const [hitlRecords, setHitlRecords] = useState([]);
  const [agentRuns, setAgentRuns] = useState([]);
  const [traceEvents, setTraceEvents] = useState([]);

  const refresh = useCallback(
    async (traceRunId = runId) => {
      try {
        const user = encodeURIComponent(userId);
        const [records, runs, trace] = await Promise.all([
          requestJson(`${apiBase}/hitl?user_id=${user}`),
          requestJson(`${apiBase}/agent/runs?user_id=${user}`),
          traceRunId ? requestJson(`${apiBase}/agent/runs/${traceRunId}/trace`) : Promise.resolve([]),
        ]);
        setHitlRecords(records || []);
        setAgentRuns(runs || []);
        setTraceEvents(trace || []);
      } catch {
        // Observability panels are best-effort and must not block the workspace.
      }
    },
    [apiBase, userId, runId],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (!poll) return undefined;
    const id = window.setInterval(() => refresh(), 5000);
    return () => window.clearInterval(id);
  }, [poll, refresh]);

  async function decideHitl(recordId, decision, comment) {
    await runTask(`${decision === "approve" ? "Approving" : "Rejecting"} review item`, async () => {
      await requestJson(`${apiBase}/hitl/${recordId}/${decision}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewer: userId, comment: comment || "Reviewed in the workspace" }),
      });
      await refresh();
      showToast(`Review item ${decision === "approve" ? "approved" : "rejected"}`, "success");
    }, false);
  }

  const pendingCount = hitlRecords.filter((record) => record.status === "pending").length;
  return { hitlRecords, agentRuns, traceEvents, pendingCount, refresh, decideHitl };
}
