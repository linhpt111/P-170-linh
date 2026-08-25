import React, { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { InlineStatus, Modal } from "../shared/ui.jsx";

// Files a finished report into any workspace folder, including a different
// workspace than the one it was profiled in.
export function SaveToFolderDialog({
  title = "Save report to folder",
  itemName,
  workspaces = [],
  initialWorkspaceId,
  loadFolders,
  onClose,
  onSave,
}) {
  const known = workspaces.some((workspace) => workspace.id === initialWorkspaceId);
  const [workspaceId, setWorkspaceId] = useState((known ? initialWorkspaceId : workspaces[0]?.id) || "");
  const [folders, setFolders] = useState([]);
  const [folderId, setFolderId] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!workspaceId) return;
      setError("");
      setLoading(true);
      try {
        const items = await loadFolders(workspaceId);
        if (cancelled) return;
        setFolders(items || []);
        setFolderId(items?.[0]?.id || "");
      } catch {
        // The report may still reference a workspace that has since been deleted.
        if (cancelled) return;
        setFolders([]);
        setFolderId("");
        setError("This workspace is no longer available. Pick another one.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, loadFolders]);

  async function submit(event) {
    event.preventDefault();
    if (!folderId) return;
    setSaving(true);
    try {
      await onSave({ workspaceId, folderId });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={title}
      subject={itemName}
      onClose={onClose}
      asForm
      onSubmit={submit}
      footer={(
        <>
          <button className="secondary-button" type="button" onClick={onClose}>Cancel</button>
          <button className="primary-button" type="submit" disabled={saving || !folderId}>
            <Save size={15} /> {saving ? "Saving..." : "Save here"}
          </button>
        </>
      )}
    >
        <label>
          Workspace
          <select value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
            ))}
          </select>
        </label>
        <label>
          Folder
          <select
            value={folderId}
            onChange={(event) => setFolderId(event.target.value)}
            disabled={loading || !folders.length}
          >
            {loading ? <option value="">Loading folders...</option> : null}
            {folders.map((folder) => (
              <option key={folder.id} value={folder.id}>{folder.name}</option>
            ))}
          </select>
        </label>
        {error ? <InlineStatus tone="critical">{error}</InlineStatus> : null}
    </Modal>
  );
}
