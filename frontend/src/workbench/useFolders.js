import { useCallback, useEffect, useRef, useState } from "react";
import { createFolder, deleteFolder, listFolders, renameFolder } from "../services/api.js";

/* The folders of the file tree. The default folder ("General", shown as Draft)
   always exists; until the list arrives it stands in on its own. */
export const DEFAULT_WORKSPACE_ID = "ws-unclassified";
const FALLBACK = [{ id: `fld-${DEFAULT_WORKSPACE_ID}`, workspace_id: DEFAULT_WORKSPACE_ID, name: "General", is_default: true }];

export function useFolders({ apiBase, showToast }) {
  const [folders, setFolders] = useState(FALLBACK);
  const [loading, setLoading] = useState(false);
  const requestRef = useRef(0);

  const reload = useCallback(async () => {
    const ticket = ++requestRef.current;
    setLoading(true);
    try {
      const next = await listFolders(apiBase);
      if (ticket === requestRef.current && next?.length) setFolders(next);
      return next;
    } catch (error) {
      if (ticket === requestRef.current) showToast(error.message || "Could not load the folders", "critical");
      return null;
    } finally {
      if (ticket === requestRef.current) setLoading(false);
    }
  }, [apiBase, showToast]);

  useEffect(() => {
    reload();
  }, [reload]);

  /* Each action reports its own failure and returns null, so callers only
     handle the happy path. */
  const act = useCallback(
    async (action, success) => {
      try {
        const result = await action();
        await reload();
        if (success) showToast(success(result), "success");
        return result;
      } catch (error) {
        showToast(error.message, "critical");
        return null;
      }
    },
    [reload, showToast],
  );

  return {
    folders,
    loading,
    reload,
    create: (name) => act(() => createFolder(apiBase, name), (folder) => `Folder "${folder.name}" created`),
    rename: (folder, name) => act(() => renameFolder(apiBase, folder.id, name)),
    remove: (folder) => act(() => deleteFolder(apiBase, folder.id), () => `Folder "${folder.name}" deleted`),
  };
}
