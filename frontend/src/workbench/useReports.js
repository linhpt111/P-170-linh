import { useCallback, useEffect, useState } from "react";
import { createHistoryEntry } from "../store/appStore.js";
import { requestJson } from "../services/api.js";

/* Profile reports: the saved list, and the one (or the batch) on screen. */
export function useReports({ apiBase, userId, runTask }) {
  const [profileReports, setProfileReports] = useState([]);
  const [resultSources, setResultSources] = useState([]);
  const [selectedProfileIndex, setSelectedProfileIndex] = useState(0);
  const [history, setHistory] = useState([]);

  const loadProfileReports = useCallback(async () => {
    try {
      const reports = await requestJson(`${apiBase}/profile/reports?user_id=${encodeURIComponent(userId)}&limit=100`);
      setProfileReports(reports || []);
    } catch {
      // Report history is best-effort while the backend is starting.
    }
  }, [apiBase, userId]);

  useEffect(() => {
    loadProfileReports();
  }, [loadProfileReports]);

  function showResults(sources, addToHistory = true) {
    setResultSources(sources);
    setSelectedProfileIndex(0);
    if (addToHistory) setHistory((current) => sources.map(createHistoryEntry).concat(current));
  }

  function handleProfileComplete(collection) {
    const sources = collection?.sources || [];
    if (!sources.length) return null;
    showResults(sources);
    loadProfileReports();
    return sources[0];
  }

  async function openStoredReport(runId) {
    if (!runId) return null;
    let report = null;
    await runTask("Loading saved report", async () => {
      const data = await requestJson(`${apiBase}/profile/reports/${runId}?user_id=${encodeURIComponent(userId)}`);
      if (data?.report) {
        report = data.report;
        showResults([data.report], false);
      }
    }, false);
    return report;
  }

  const displayResult = resultSources[selectedProfileIndex] || null;
  return {
    profileReports,
    loadProfileReports,
    resultSources,
    selectedProfileIndex,
    setSelectedProfileIndex,
    displayResult,
    history,
    handleProfileComplete,
    openStoredReport,
  };
}
