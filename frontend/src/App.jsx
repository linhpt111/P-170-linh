/* The application shell.
 *
 * This file owns what is shared across screens — session, routing, workspaces,
 * saved reports, chat and governance — and nothing else. The profiling flow owns
 * its own state in ProfilingFlow, which is why the source, column, rule, test
 * and masking state that used to live here is gone: it belongs to one flow, not
 * to the shell.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { LoginView } from "./auth/LoginView.jsx";
import { getSession, logout } from "./auth/session.js";
import { AgentWorkspaceView } from "./agent/AgentWorkspaceView.jsx";
import { DashboardView } from "./dashboard/DashboardView.jsx";
import { HistoryView } from "./history/HistoryView.jsx";
import { Sidebar } from "./layout/Sidebar.jsx";
import { Topbar } from "./layout/Topbar.jsx";
import { WorkspaceContextBar } from "./layout/WorkspaceContextBar.jsx";
import { ProfilingFlow } from "./profiling/ProfilingFlow.jsx";
import { StatisticalTestsView } from "./profiling/StatisticalTestsView.jsx";
import { ReviewCenterView } from "./review/ReviewCenterView.jsx";
import { ResultsView } from "./results/ResultsView.jsx";
import { SettingsView } from "./settings/SettingsView.jsx";
import { Toast } from "./shared/components.jsx";
import { useAsyncTask } from "./hooks/useAsyncTask.js";
import { useToast } from "./hooks/useToast.js";
import { createHistoryEntry } from "./store/appStore.js";
import { DEFAULT_API_BASE, fileForm, requestJson } from "./services/api.js";
import { WorkspaceOverviewView } from "./workspaces/WorkspaceOverviewView.jsx";
import { WorkspacesView } from "./workspaces/WorkspacesView.jsx";
import { NewItemDialog } from "./workspaces/NewItemDialog.jsx";
import { SaveToFolderDialog } from "./workspaces/SaveToFolderDialog.jsx";
import { SavedTestDialog } from "./workspaces/SavedTestDialog.jsx";
import { useWorkspaces } from "./workspaces/useWorkspaces.js";

const VALID_VIEWS = new Set([
  "dashboard",
  "workspaces",
  "overview",
  "workspace",
  "reports",
  "agent",
  "review",
  "history",
  "tests",
  "settings",
]);
/* Views that only make sense with a workspace open. Settings is not one of them:
 * it is a single global page, not a copy per workspace. */
const WORKSPACE_VIEWS = new Set(["overview", "workspace", "reports", "agent", "review", "history", "tests"]);
const APP_STATE_SESSION_KEY = "profiling-agent.sessionState";
const CHAT_WELCOME_MESSAGE = {
  id: "welcome",
  role: "agent",
  text: "Ask me about a saved report, or describe the profiling you want and I will configure it.",
};

export default function App() {
  const initialRoute = getRouteFromLocation();
  const initialSessionState = getStoredSessionState();
  const [session, setSession] = useState(() => getSession());
  const [newItemOpen, setNewItemOpen] = useState(false);
  const [apiBase, setApiBase] = useState(DEFAULT_API_BASE);
  const [activeView, setActiveViewState] = useState(
    initialRoute.view !== "dashboard" ? initialRoute.view : initialSessionState.activeView || initialRoute.view,
  );

  const [result, setResult] = useState(initialSessionState.result || null);
  const [resultSources, setResultSources] = useState(initialSessionState.resultSources || []);
  const [selectedProfileIndex, setSelectedProfileIndex] = useState(initialSessionState.selectedProfileIndex || 0);
  const [history, setHistory] = useState(initialSessionState.history || []);
  const [profileReports, setProfileReports] = useState(initialSessionState.profileReports || []);

  const chatUserId = session?.id || "anonymous";
  const [conversationId, setConversationId] = useState(initialSessionState.conversationId || null);
  const [conversations, setConversations] = useState([]);
  const [chatMessages, setChatMessages] = useState([CHAT_WELCOME_MESSAGE]);
  const [chatInput, setChatInput] = useState("");
  const [hitlRecords, setHitlRecords] = useState(initialSessionState.hitlRecords || []);
  const [agentRuns, setAgentRuns] = useState(initialSessionState.agentRuns || []);
  const [traceEvents, setTraceEvents] = useState(initialSessionState.traceEvents || []);
  const [userWorkspace, setUserWorkspace] = useState(initialSessionState.userWorkspace || null);
  const [knowledgeDocs, setKnowledgeDocs] = useState(initialSessionState.knowledgeDocs || []);
  const [userRules, setUserRules] = useState(initialSessionState.userRules || []);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // 252px is the design's rail width (--fd-rail-width). A width the user has
  // dragged to before still wins.
  const [sidebarWidth, setSidebarWidth] = useState(initialSessionState.sidebarWidth || 252);
  const routeReadyRef = useRef(false);
  const restoringRouteRef = useRef(false);

  const { toast, showToast } = useToast();
  const { loading, runTask } = useAsyncTask(showToast);
  const workspaceState = useWorkspaces({
    apiBase,
    userId: chatUserId,
    runTask,
    showToast,
    initial: {
      activeWorkspaceId: initialRoute.workspaceId || initialSessionState.activeWorkspaceId,
      openWorkspaceId: initialRoute.workspaceId || initialSessionState.openWorkspaceId,
    },
  });
  const {
    workspaces,
    activeWorkspaceId,
    openWorkspaceId,
    detail: workspaceDetail,
    detailLoading: workspaceDetailLoading,
    selectedFolderId,
    setSelectedFolderId,
    viewedArtifact,
    setViewedArtifact,
    savingReport,
    setSavingReport,
    loadWorkspaces,
    loadFolders,
    openWorkspace,
    closeWorkspace,
    createWorkspace,
    updateWorkspace,
    deleteWorkspace,
    createFolder,
    deleteFolder,
    moveReportToFolder,
    exportReportPdf,
    downloadArtifact,
    openArtifact,
    deleteArtifact,
    saveTestResultToFolder,
  } = workspaceState;

  const displayResult = resultSources[selectedProfileIndex] || result;
  const activeWorkspace = useMemo(
    () => workspaces.find((workspace) => workspace.id === activeWorkspaceId) || null,
    [activeWorkspaceId, workspaces],
  );
  const activeWorkspaceReports = useMemo(
    () => profileReports.filter((report) => report.workspace_id === activeWorkspaceId),
    [activeWorkspaceId, profileReports],
  );
  const lastRunId = displayResult?.agent_run?.run_id || profileReports[0]?.run_id || null;

  /* ---- persistence and routing ----------------------------------------- */

  useEffect(() => {
    saveStoredSessionState({
      activeView,
      result,
      resultSources,
      selectedProfileIndex,
      history,
      profileReports,
      hitlRecords,
      agentRuns,
      traceEvents,
      userWorkspace,
      knowledgeDocs: knowledgeDocs.map(({ extracted_text, ...doc }) => doc),
      userRules,
      activeWorkspaceId,
      openWorkspaceId,
      conversationId,
      sidebarWidth,
    });
  }, [
    activeView,
    result,
    resultSources,
    selectedProfileIndex,
    history,
    profileReports,
    hitlRecords,
    agentRuns,
    traceEvents,
    userWorkspace,
    knowledgeDocs,
    userRules,
    activeWorkspaceId,
    openWorkspaceId,
    conversationId,
    sidebarWidth,
  ]);

  useEffect(() => {
    const onPopState = () => {
      const route = getRouteFromLocation();
      restoringRouteRef.current = true;
      setActiveViewState(route.view);
      if (route.workspaceId) openWorkspace(route.workspaceId);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const route = {
      view: activeView,
      workspaceId: activeView !== "dashboard" ? openWorkspaceId : null,
    };
    const nextUrl = routeToUrl(route);
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

    if (!routeReadyRef.current) {
      window.history.replaceState(route, "", nextUrl);
      routeReadyRef.current = true;
      return;
    }
    if (restoringRouteRef.current) {
      restoringRouteRef.current = false;
      return;
    }
    if (nextUrl !== currentUrl) window.history.pushState(route, "", nextUrl);
  }, [activeView, openWorkspaceId]);

  useEffect(() => {
    if (!session || !workspaces.length || !openWorkspaceId || workspaceDetail || workspaceDetailLoading) return;
    openWorkspace(openWorkspaceId);
  }, [openWorkspaceId, session, workspaceDetail, workspaceDetailLoading, workspaces.length]);

  /* ---- data loading ------------------------------------------------------ */

  useEffect(() => {
    if (!session) return undefined;
    let cancelled = false;
    async function restoreServerChat() {
      try {
        const items = await requestJson(
          `${apiBase}/conversations?user_id=${encodeURIComponent(chatUserId)}&limit=50`,
        );
        if (cancelled) return;
        setConversations(items || []);
        const selectedId = items?.some((item) => item.id === conversationId) ? conversationId : items?.[0]?.id;
        if (conversationId && selectedId !== conversationId) setConversationId(selectedId || null);
        if (!selectedId) return;
        const messages = await requestJson(
          `${apiBase}/conversations/${selectedId}/messages?user_id=${encodeURIComponent(chatUserId)}&limit=200`,
        );
        if (cancelled) return;
        setConversationId(selectedId);
        setChatMessages(messages?.length ? messages.map(toClientChatMessage) : [CHAT_WELCOME_MESSAGE]);
      } catch {
        // Chat history is best-effort while the backend is starting.
      }
    }
    restoreServerChat();
    return () => {
      cancelled = true;
    };
  }, [apiBase, chatUserId, session]);

  useEffect(() => {
    if (!session) return;
    refreshAgentGovernance();
    loadProfileReports();
    loadWorkspaces();
    loadUserWorkspace();
    loadKnowledgeDocs();
    loadUserRules();
  }, [apiBase, chatUserId, session, loadWorkspaces]);

  useEffect(() => {
    if (!session) return;
    const runId = displayResult?.agent_run?.run_id;
    if (!runId) return;
    refreshAgentGovernance(runId);
  }, [displayResult?.agent_run?.run_id, session]);

  useEffect(() => {
    if (!session) return undefined;
    if (!["dashboard", "reports", "agent", "overview", "review"].includes(activeView)) return undefined;
    const intervalId = window.setInterval(() => {
      refreshAgentGovernance(displayResult?.agent_run?.run_id);
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [activeView, apiBase, displayResult?.agent_run?.run_id, session]);

  /* ---- navigation --------------------------------------------------------- */

  function setActiveView(nextView) {
    setActiveViewState((current) => {
      const value = typeof nextView === "function" ? nextView(current) : nextView;
      if (WORKSPACE_VIEWS.has(value) && !openWorkspaceId && activeWorkspaceId) openWorkspace(activeWorkspaceId);
      return VALID_VIEWS.has(value) ? value : current;
    });
  }

  function openWorkspaceFromNav(workspaceId) {
    openWorkspace(workspaceId);
    setActiveView("overview");
  }

  function openAllWorkspaces() {
    closeWorkspace();
    setActiveView("workspaces");
  }

  function openWorkspaceView(nextView, workspaceId = activeWorkspaceId) {
    if (workspaceId) openWorkspace(workspaceId);
    setActiveView(nextView);
  }

  function selectNewItem(itemType) {
    setNewItemOpen(false);
    setActiveView(itemType === "test" ? "tests" : "workspace");
  }

  function startSidebarResize(event) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;

    function onMove(moveEvent) {
      const nextWidth = Math.min(420, Math.max(72, startWidth + moveEvent.clientX - startX));
      setSidebarWidth(nextWidth);
      if (nextWidth > 96 && sidebarCollapsed) setSidebarCollapsed(false);
    }
    function onUp() {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.classList.remove("is-resizing-panel");
    }

    document.body.classList.add("is-resizing-panel");
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  /* ---- reports ------------------------------------------------------------ */

  function setProfileResult(data, addToHistory = true) {
    setResult(data);
    setResultSources(data ? [data] : []);
    setSelectedProfileIndex(0);
    if (addToHistory && data) setHistory((current) => [createHistoryEntry(data), ...current]);
    loadProfileReports();
    loadWorkspaces();
  }

  function handleProfileComplete(collection) {
    const sources = collection?.sources || [];
    if (!sources.length) return;
    setResult(sources[0]);
    setResultSources(sources);
    setSelectedProfileIndex(0);
    setHistory((current) => sources.map(createHistoryEntry).concat(current));
    loadProfileReports();
    loadWorkspaces();
    refreshAgentGovernance(sources[0]?.agent_run?.run_id);
    setActiveView("reports");
  }

  async function loadProfileReports() {
    try {
      const reports = await requestJson(
        `${apiBase}/profile/reports?user_id=${encodeURIComponent(chatUserId)}&limit=100`,
      );
      setProfileReports(reports || []);
    } catch {
      // Report history is best-effort while the backend is starting.
    }
  }

  async function openStoredReport(runId, nextView = "reports") {
    if (!runId) return;
    await runTask("Loading saved report", async () => {
      const summary = profileReports.find((report) => report.run_id === runId);
      if (summary?.workspace_id) openWorkspace(summary.workspace_id);
      const data = await requestJson(
        `${apiBase}/profile/reports/${runId}?user_id=${encodeURIComponent(chatUserId)}`,
      );
      if (data?.report) {
        setProfileResult(data.report, false);
        setActiveView(nextView);
      }
    }, false);
  }

  /* ---- identity, documents, rules ----------------------------------------- */

  async function loadUserWorkspace() {
    try {
      setUserWorkspace(await requestJson(`${apiBase}/users/${encodeURIComponent(chatUserId)}/workspace`));
    } catch {
      // User workspace is best-effort for MVP identity.
    }
  }

  async function updateUserWorkspace(nextValues) {
    await runTask("Saving profile", async () => {
      const workspace = await requestJson(`${apiBase}/users/${encodeURIComponent(chatUserId)}/workspace`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: nextValues.display_name || "Analyst",
          role: nextValues.role || "data_analyst",
          metadata: nextValues.metadata || {},
        }),
      });
      setUserWorkspace(workspace);
      showToast("Profile saved", "success");
    }, false);
  }

  async function loadKnowledgeDocs() {
    try {
      setKnowledgeDocs((await requestJson(`${apiBase}/knowledge/documents?user_id=${encodeURIComponent(chatUserId)}`)) || []);
    } catch {
      // Knowledge documents are optional.
    }
  }

  async function uploadKnowledgeDocs(fileList) {
    const selectedFiles = Array.from(fileList || []);
    if (!selectedFiles.length) return [];
    const uploaded = [];
    await runTask("Uploading requirement docs", async () => {
      for (const file of selectedFiles) {
        const form = fileForm(file, "file");
        form.append("user_id", chatUserId);
        uploaded.push(await requestJson(`${apiBase}/knowledge/documents`, { method: "POST", body: form }));
      }
      setKnowledgeDocs((current) => [...uploaded, ...current]);
      showToast(`Uploaded ${uploaded.length} requirement document(s)`, "success");
    }, false);
    return uploaded;
  }

  async function loadUserRules() {
    try {
      setUserRules((await requestJson(`${apiBase}/users/${encodeURIComponent(chatUserId)}/rules`)) || []);
    } catch {
      // Rules are optional metadata.
    }
  }

  /* ---- agent chat and governance ------------------------------------------ */

  async function askAgent(messageText, options = {}) {
    const message = String(messageText || "").trim();
    if (!message) return;
    const finalMessage = options.context ? `${message}\n\nContext:\n${options.context}` : message;
    setChatInput("");
    setChatMessages((current) => [...current, { id: `pending-${Date.now()}`, role: "user", text: message }]);

    await runTask("Asking agent", async () => {
      const runId = options.runId || displayResult?.agent_run?.run_id || null;
      const postChat = (nextConversationId) =>
        requestJson(`${apiBase}/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: finalMessage,
            conversation_id: nextConversationId,
            user_id: chatUserId,
            run_id: runId,
          }),
        });

      let data;
      try {
        data = await postChat(conversationId);
      } catch (error) {
        if (isStaleConversationError(error)) {
          setConversationId(null);
          data = await postChat(null);
        } else {
          setChatMessages((current) => [
            ...current,
            { id: `agent-error-${Date.now()}`, role: "agent", text: error.message || "Agent request failed." },
          ]);
          throw error;
        }
      }

      setConversationId(data.conversation_id);
      setChatMessages((current) => [
        ...current,
        { id: data.run_id || `agent-${Date.now()}`, role: "agent", text: data.response || "No response.", runId: data.run_id },
      ]);
      try {
        const [messages, items] = await Promise.all([
          requestJson(`${apiBase}/conversations/${data.conversation_id}/messages?user_id=${encodeURIComponent(chatUserId)}&limit=200`),
          requestJson(`${apiBase}/conversations?user_id=${encodeURIComponent(chatUserId)}&limit=50`),
        ]);
        setChatMessages(messages?.length ? messages.map(toClientChatMessage) : [CHAT_WELCOME_MESSAGE]);
        setConversations(items || []);
        await refreshAgentGovernance(runId);
      } catch {
        // Keep the live response visible even if history sync is temporarily unavailable.
      }
    }, false);
  }

  async function selectConversation(nextConversationId) {
    if (!nextConversationId) return;
    setConversationId(nextConversationId);
    try {
      const messages = await requestJson(
        `${apiBase}/conversations/${nextConversationId}/messages?user_id=${encodeURIComponent(chatUserId)}&limit=200`,
      );
      setChatMessages(messages?.length ? messages.map(toClientChatMessage) : [CHAT_WELCOME_MESSAGE]);
    } catch (error) {
      showToast(error.message || "Could not load conversation", "error");
    }
  }

  function startNewConversation() {
    setConversationId(null);
    setChatMessages([CHAT_WELCOME_MESSAGE]);
    setChatInput("");
  }

  async function refreshAgentGovernance(runId = displayResult?.agent_run?.run_id) {
    try {
      const [records, runs, trace] = await Promise.all([
        requestJson(`${apiBase}/hitl?user_id=${encodeURIComponent(chatUserId)}`),
        requestJson(`${apiBase}/agent/runs?user_id=${encodeURIComponent(chatUserId)}`),
        runId ? requestJson(`${apiBase}/agent/runs/${runId}/trace`) : Promise.resolve([]),
      ]);
      setHitlRecords(records || []);
      setAgentRuns(runs || []);
      setTraceEvents(trace || []);
    } catch {
      // Observability panels are best-effort and should not block profiling UX.
    }
  }

  async function decideHitl(recordId, decision, comment) {
    await runTask(`${decision === "approve" ? "Approving" : "Rejecting"} review item`, async () => {
      await requestJson(`${apiBase}/hitl/${recordId}/${decision}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewer: chatUserId, comment: comment || "Reviewed in the workspace" }),
      });
      await refreshAgentGovernance();
      showToast(`Review item ${decision === "approve" ? "approved" : "rejected"}`, "success");
    }, false);
  }

  /* ---- render -------------------------------------------------------------- */

  if (!session) return <LoginView onLogin={setSession} />;
  if (session.role !== "da") {
    return <RoleComingSoon session={session} onLogout={() => { logout(); setSession(null); }} />;
  }

  return (
    <div
      className={`app-shell agent-collapsed ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}
      style={{ "--sidebar-width": `${sidebarWidth}px` }}
    >
      <Sidebar
        activeView={activeView}
        setActiveView={setActiveView}
        loading={loading}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        onResizeStart={startSidebarResize}
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        openWorkspaceId={openWorkspaceId}
        onOpenWorkspace={openWorkspaceFromNav}
        onOpenAllWorkspaces={openAllWorkspaces}
      />
      <main className="main-panel">
        <Topbar session={session} onLogout={() => { logout(); setSession(null); }} />

        {/* The folders view is a workspace view too, so it keeps the nav. Only the
            global screens — the dashboard, all-workspaces, and settings — drop it. */}
        {openWorkspaceId && !["dashboard", "settings"].includes(activeView) ? (
          <WorkspaceContextBar
            workspace={activeWorkspace}
            activeView={activeView}
            onNavigate={(view) => openWorkspaceView(view)}
            onBack={openAllWorkspaces}
            onNewItem={() => setNewItemOpen(true)}
          />
        ) : null}

        {activeView === "dashboard" && (
          <DashboardView
            result={displayResult}
            history={history}
            agentRuns={agentRuns}
            hitlRecords={hitlRecords}
            profileReports={profileReports}
            onOpenReports={() => openWorkspaceView("reports")}
            onOpenWorkspace={() => openWorkspaceView("workspace")}
          />
        )}

        {activeView === "workspaces" && (
          <WorkspacesView
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            openWorkspaceId={openWorkspaceId}
            workspaceDetail={workspaceDetail}
            detailLoading={workspaceDetailLoading}
            selectedFolderId={selectedFolderId}
            onSelectFolder={setSelectedFolderId}
            onOpenWorkspace={openWorkspaceFromNav}
            onCreateWorkspace={createWorkspace}
            onUpdateWorkspace={updateWorkspace}
            onDeleteWorkspace={deleteWorkspace}
            onOpenReport={(runId) => openStoredReport(runId, "reports")}
            onMoveReportToFolder={moveReportToFolder}
            onNewItem={() => setNewItemOpen(true)}
            onCreateFolder={createFolder}
            onDeleteFolder={deleteFolder}
            onExportPdf={exportReportPdf}
            onOpenArtifact={openArtifact}
            onDownloadArtifact={downloadArtifact}
            onDeleteArtifact={deleteArtifact}
          />
        )}

        {activeView === "overview" && (
          <WorkspaceOverviewView
            workspace={activeWorkspace}
            detail={workspaceDetail}
            reports={activeWorkspaceReports}
            hitlRecords={hitlRecords}
            agentRuns={agentRuns}
            onNavigate={(view) => openWorkspaceView(view)}
            onOpenReport={(runId) => openStoredReport(runId, "reports")}
            onNewProfiling={() => openWorkspaceView("workspace")}
          />
        )}

        {activeView === "workspace" && (
          <ProfilingFlow
            apiBase={apiBase}
            userId={chatUserId}
            workspaceId={activeWorkspaceId}
            runTask={runTask}
            showToast={showToast}
            loading={loading}
            onProfileComplete={handleProfileComplete}
            knowledgeDocs={knowledgeDocs}
            uploadKnowledgeDocs={uploadKnowledgeDocs}
            lastRunId={lastRunId}
          />
        )}

        {activeView === "reports" && (
          <ResultsView
            result={displayResult}
            resultSources={resultSources}
            selectedProfileIndex={selectedProfileIndex}
            setSelectedProfileIndex={setSelectedProfileIndex}
            quality={displayResult?.quality_summary || {}}
            traceEvents={traceEvents}
            hitlRecords={hitlRecords}
            decideHitl={decideHitl}
            savedReports={activeWorkspaceReports}
            openStoredReport={openStoredReport}
            apiBase={apiBase}
            userId={chatUserId}
            onNewItem={() => setNewItemOpen(true)}
          />
        )}

        {activeView === "agent" && (
          <AgentWorkspaceView
            currentReport={displayResult}
            profileReports={activeWorkspaceReports}
            openStoredReport={(runId) => openStoredReport(runId, "agent")}
            chatMessages={chatMessages}
            conversations={conversations}
            conversationId={conversationId}
            selectConversation={selectConversation}
            startNewConversation={startNewConversation}
            chatInput={chatInput}
            setChatInput={setChatInput}
            askAgent={askAgent}
            hitlRecords={hitlRecords}
            loading={loading}
            onOpenReports={() => setActiveView("reports")}
            knowledgeDocs={knowledgeDocs}
            uploadKnowledgeDocs={uploadKnowledgeDocs}
          />
        )}

        {activeView === "review" && (
          <ReviewCenterView hitlRecords={hitlRecords} agentRuns={agentRuns} decideHitl={decideHitl} />
        )}

        {activeView === "history" && (
          <HistoryView
            history={history}
            profileReports={activeWorkspaceReports}
            conversations={conversations}
            agentRuns={agentRuns}
            openStoredReport={openStoredReport}
            selectConversation={selectConversation}
            setActiveView={setActiveView}
          />
        )}

        {activeView === "tests" && (
          <StatisticalTestsView
            apiBase={apiBase}
            userId={chatUserId}
            runTask={runTask}
            showToast={showToast}
            onSaveResult={(testResult) => setSavingReport({ kind: "statistical_test", result: testResult })}
            onOpenProfiling={() => openWorkspaceView("workspace")}
          />
        )}

        {activeView === "settings" && (
          <SettingsView
            apiBase={apiBase}
            setApiBase={setApiBase}
            userWorkspace={userWorkspace}
            updateUserWorkspace={updateUserWorkspace}
            userRules={userRules}
            knowledgeDocs={knowledgeDocs}
          />
        )}
      </main>

      {toast && <Toast toast={toast} />}
      {newItemOpen ? (
        <NewItemDialog
          workspaceName={activeWorkspace?.name || "Workspace"}
          onClose={() => setNewItemOpen(false)}
          onSelect={selectNewItem}
        />
      ) : null}
      {savingReport?.kind === "statistical_test" ? (
        <SaveToFolderDialog
          title="Save statistical test"
          itemName={savingReport.result?.source_name || "Test result"}
          workspaces={workspaces}
          initialWorkspaceId={activeWorkspaceId}
          loadFolders={loadFolders}
          onClose={() => setSavingReport(null)}
          onSave={({ workspaceId, folderId }) =>
            saveTestResultToFolder({
              workspaceId,
              folderId,
              name: `${savingReport.result?.test_type || "Statistical test"} - ${savingReport.result?.source_name || "result"}`,
              result: savingReport.result,
            })
          }
        />
      ) : null}
      {viewedArtifact ? <SavedTestDialog artifact={viewedArtifact} onClose={() => setViewedArtifact(null)} /> : null}
    </div>
  );
}

function RoleComingSoon({ session, onLogout }) {
  const title = session.role === "admin" ? "Admin workspace" : "User workspace";
  return (
    <main className="role-soon-shell">
      <section className="role-soon-card">
        <span className="fabric-kicker">{session.role}</span>
        <h1>{title} is coming soon</h1>
        <p>
          You are signed in as <b>{session.displayName}</b>. The current build enables the
          Data Analyst role only; user and admin workflows will be added later.
        </p>
        <button className="secondary-button" type="button" onClick={onLogout}>Sign out</button>
      </section>
    </main>
  );
}

function getRouteFromLocation() {
  if (typeof window === "undefined") return { view: "dashboard", workspaceId: null };
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view") || "dashboard";
  return {
    view: VALID_VIEWS.has(view) ? view : "dashboard",
    workspaceId: params.get("workspace") || null,
  };
}

function routeToUrl(route) {
  const params = new URLSearchParams();
  if (route.view !== "dashboard") params.set("view", route.view);
  if (route.workspaceId) params.set("workspace", route.workspaceId);
  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
}

function getStoredSessionState() {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(APP_STATE_SESSION_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveStoredSessionState(state) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(APP_STATE_SESSION_KEY, JSON.stringify(state));
  } catch {
    // Session storage is best-effort; large profiling results can exceed browser quota.
  }
}

function toClientChatMessage(message) {
  return {
    id: message.id,
    role: message.role,
    text: message.content,
    createdAt: message.created_at,
    runId: message.run_id,
  };
}

function isStaleConversationError(error) {
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("conversation") &&
    (message.includes("not found") || message.includes("does not belong") || message.includes("403"))
  );
}
