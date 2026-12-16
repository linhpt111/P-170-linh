import { useCallback, useEffect, useRef, useState } from "react";
import { fetchDataTree, importFiles, importRemote, importSample } from "../services/dataApi.js";
import { sampleNote } from "../preview/sampleNote.js";

/* The tables, saved queries and notebooks of the open workspace. */
export function useDataTree({ apiBase, userId, workspaceId, showToast }) {
  const [tree, setTree] = useState({ datasets: [], saved_queries: [], notebooks: [] });
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(null);
  const requestRef = useRef(0);

  const reload = useCallback(async () => {
    if (!workspaceId) return tree;
    const ticket = ++requestRef.current;
    setLoading(true);
    try {
      const next = await fetchDataTree(apiBase, { userId, workspaceId });
      if (ticket === requestRef.current) setTree(next);
      return next;
    } catch (error) {
      if (ticket === requestRef.current) showToast(error.message || "Could not load the workspace tables", "critical");
      return null;
    } finally {
      if (ticket === requestRef.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, userId, workspaceId, showToast]);

  useEffect(() => {
    setTree({ datasets: [], saved_queries: [], notebooks: [] });
    reload();
  }, [reload]);

  /* Imports report progress through `importing` so the sidebar and the empty
     state can both show it, and refresh the tree once at the end. */
  async function runImport(label, action) {
    setImporting(label);
    try {
      const created = await action();
      const list = Array.isArray(created) ? created : [created];
      await reload();
      const sample = list.length === 1 ? sampleNote(list[0]) : null;
      showToast(
        list.length === 1
          ? `Imported ${list[0].name} (${formatCount(list[0].row_count)} rows${sample ? `, ${sample.short}` : ""})`
          : `Imported ${list.length} tables`,
        "success",
      );
      return list;
    } catch (error) {
      // Some of several tables may have come in before the failure: show them.
      await reload().catch(() => {});
      showToast(error.message || "Import failed", "critical");
      return [];
    } finally {
      setImporting(null);
    }
  }

  const uploadFiles = (files, folderId) =>
    runImport(`Importing ${files.length === 1 ? files[0].name : `${files.length} files`}`, () =>
      importFiles(apiBase, { files, userId, workspaceId, folderId }),
    );

  const importFromRemote = (body) =>
    runImport("Importing from the web", () =>
      importRemote(apiBase, { ...body, user_id: userId, workspace_id: workspaceId }),
    );

  const importFromSample = (sampleId, folderId) =>
    runImport("Importing sample", () =>
      importSample(apiBase, { sample_id: sampleId, folder_id: folderId, user_id: userId, workspace_id: workspaceId }),
    );

  return {
    datasets: tree.datasets || [],
    savedQueries: tree.saved_queries || [],
    notebooks: tree.notebooks || [],
    loading,
    importing,
    reload,
    runImport,
    uploadFiles,
    importFromRemote,
    importFromSample,
  };
}

export function formatCount(value) {
  return Number(value || 0).toLocaleString("en-US");
}

export function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (!value) return "";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}
