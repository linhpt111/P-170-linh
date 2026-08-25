import { useCallback, useState } from "react";
import { requestJson } from "../services/api.js";

export const DEFAULT_WORKSPACE_ID = "ws-unclassified";

/* Everything about workspaces, folders and saved artifacts in one place.
 *
 * This used to be nine useState hooks and thirteen functions inlined in App.jsx,
 * which meant any workspace change touched the same 1,900-line component. The
 * hook owns the state and the calls; App just renders what it returns. */
export function useWorkspaces({ apiBase, userId, runTask, showToast, initial = {} }) {
  const [workspaces, setWorkspaces] = useState(initial.workspaces || []);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(initial.activeWorkspaceId || DEFAULT_WORKSPACE_ID);
  const [openWorkspaceId, setOpenWorkspaceId] = useState(initial.openWorkspaceId || null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedFolderId, setSelectedFolderId] = useState(null);
  const [viewedArtifact, setViewedArtifact] = useState(null);
  const [workspaceDialog, setWorkspaceDialog] = useState(null);
  const [savingReport, setSavingReport] = useState(null);

  const loadWorkspaces = useCallback(async () => {
    try {
      const items = await requestJson(`${apiBase}/workspaces?user_id=${encodeURIComponent(userId)}`);
      setWorkspaces(items || []);
      setActiveWorkspaceId((current) => {
        if (!items?.length || items.some((item) => item.id === current)) return current;
        return items.find((item) => item.is_default)?.id || items[0].id;
      });
    } catch {
      // Workspace list is best-effort while the backend is starting.
    }
  }, [apiBase, userId]);

  const loadDetail = useCallback(async (workspaceId) => {
    if (!workspaceId) return;
    setDetailLoading(true);
    try {
      const next = await requestJson(
        `${apiBase}/workspaces/${workspaceId}?user_id=${encodeURIComponent(userId)}&limit=200`,
      );
      setDetail(next);
    } catch (error) {
      setDetail(null);
      showToast(error?.message || "Could not load this workspace.", "critical");
    } finally {
      setDetailLoading(false);
    }
  }, [apiBase, userId, showToast]);

  function openWorkspace(workspaceId) {
    if (!workspaceId) {
      setOpenWorkspaceId(null);
      setDetail(null);
      return;
    }
    setActiveWorkspaceId(workspaceId);
    setOpenWorkspaceId(workspaceId);
    setDetail(null);
    setSelectedFolderId(null);
    loadDetail(workspaceId);
  }

  function closeWorkspace() {
    setOpenWorkspaceId(null);
    setDetail(null);
    setSelectedFolderId(null);
    loadWorkspaces();
  }

  async function createWorkspace(values) {
    await runTask("Creating workspace", async () => {
      const created = await requestJson(`${apiBase}/workspaces`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      await loadWorkspaces();
      setActiveWorkspaceId(created.id);
      showToast(`Workspace "${created.name}" created`, "success");
    }, false);
  }

  async function updateWorkspace(workspaceId, values) {
    await runTask("Saving workspace", async () => {
      await requestJson(`${apiBase}/workspaces/${workspaceId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      await loadWorkspaces();
      showToast("Workspace updated", "success");
    }, false);
  }

  async function deleteWorkspace(workspace) {
    const message = workspace.report_count
      ? `Delete "${workspace.name}"? Its ${workspace.report_count} report(s) move back to Unclassified.`
      : `Delete "${workspace.name}"?`;
    if (!window.confirm(message)) return;
    await runTask("Deleting workspace", async () => {
      await requestJson(`${apiBase}/workspaces/${workspace.id}`, { method: "DELETE" });
      if (activeWorkspaceId === workspace.id) setActiveWorkspaceId(DEFAULT_WORKSPACE_ID);
      await loadWorkspaces();
      showToast(`Workspace "${workspace.name}" deleted`, "success");
    }, false);
  }

  async function createFolder(name) {
    await runTask("Creating folder", async () => {
      const folder = await requestJson(`${apiBase}/workspaces/${openWorkspaceId}/folders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      await loadDetail(openWorkspaceId);
      setSelectedFolderId(folder.id);
      showToast(`Folder "${folder.name}" created`, "success");
    }, false);
  }

  async function deleteFolder(folder) {
    const total = (folder.report_count || 0) + (folder.artifact_count || 0);
    const message = total
      ? `Delete "${folder.name}"? Its ${total} item(s) move to the General folder.`
      : `Delete the empty folder "${folder.name}"?`;
    if (!window.confirm(message)) return;
    await runTask("Deleting folder", async () => {
      await requestJson(`${apiBase}/folders/${folder.id}`, { method: "DELETE" });
      if (selectedFolderId === folder.id) setSelectedFolderId(null);
      await loadDetail(openWorkspaceId);
      showToast(`Folder "${folder.name}" deleted`, "success");
    }, false);
  }

  async function moveReportToFolder(report, folderId) {
    if (!folderId || folderId === report.folder_id) return;
    await runTask("Filing report", async () => {
      await requestJson(`${apiBase}/profile/reports/${report.run_id}/folder`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder_id: folderId }),
      });
      await loadDetail(openWorkspaceId);
      showToast(`"${report.source_name}" filed`, "success");
    }, false);
  }

  async function exportReportPdf(report) {
    await runTask("Exporting PDF", async () => {
      const artifact = await requestJson(`${apiBase}/profile/reports/${report.run_id}/pdf`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspace_id: report.workspace_id,
          folder_id: report.folder_id,
          user_id: userId,
        }),
      });
      await loadDetail(openWorkspaceId);
      showToast(`Saved ${artifact.name} to this folder`, "success");
    }, false);
  }

  function downloadArtifact(artifact) {
    window.open(`${apiBase}/artifacts/${artifact.id}/download`, "_blank", "noopener");
  }

  async function openArtifact(artifact) {
    await runTask("Loading saved result", async () => {
      setViewedArtifact(await requestJson(`${apiBase}/artifacts/${artifact.id}`));
    }, false);
  }

  async function deleteArtifact(artifact) {
    if (!window.confirm(`Delete "${artifact.name}"? This cannot be undone.`)) return;
    await runTask("Deleting saved item", async () => {
      await requestJson(`${apiBase}/artifacts/${artifact.id}`, { method: "DELETE" });
      await loadDetail(openWorkspaceId);
      showToast(`"${artifact.name}" deleted`, "success");
    }, false);
  }

  /* The result is passed in rather than read from App state so the hook stays
     independent of the statistical-test screen. */
  async function saveTestResultToFolder({ workspaceId = activeWorkspaceId, folderId, name, result }) {
    if (!result) return;
    await runTask("Saving test result", async () => {
      const artifact = await requestJson(
        `${apiBase}/workspaces/${workspaceId}/artifacts/statistical-test`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            workspace_id: workspaceId,
            folder_id: folderId || null,
            user_id: userId,
            name: name || "",
            result,
          }),
        },
      );
      if (openWorkspaceId) await loadDetail(openWorkspaceId);
      showToast(`Saved "${artifact.name}" to this workspace`, "success");
    }, false);
  }

  const loadFolders = useCallback((workspaceId) => {
    return requestJson(`${apiBase}/workspaces/${workspaceId}/folders?user_id=${encodeURIComponent(userId)}`);
  }, [apiBase, userId]);

  return {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    openWorkspaceId,
    setOpenWorkspaceId,
    detail,
    detailLoading,
    selectedFolderId,
    setSelectedFolderId,
    viewedArtifact,
    setViewedArtifact,
    workspaceDialog,
    setWorkspaceDialog,
    savingReport,
    setSavingReport,
    loadWorkspaces,
    loadDetail,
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
  };
}
